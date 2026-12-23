/**
 * Holds back sources that show up already popular.
 *
 * A real new publisher starts small: we sync daily, so its first appearance
 * catches it with a handful of installs. A source we have never seen whose
 * skill already has hundreds is unusual, and it is what the Dec 2026 campaign
 * looked like (lib/blockedSources.ts). Measured on production over the eight
 * weeks to Dec 22 2026: 500+ installs on first sight describes all 521 campaign
 * sources and 54 of 1,457 legitimate ones, about one a day.
 *
 * No content is read. The cost is one small row per newly listed skill.
 *
 * What it does not catch: a source that starts under the line and is inflated
 * later, or an established repo that turns malicious.
 *
 * A repo we already list that gets renamed also looks like this, because
 * skills.sh carries the installs over to the new name: 39 of those 54. So after
 * each sync, heldSources:releaseRenamed asks GitHub for the repo's id, which a
 * rename doesn't change, and lets it in if we already list that repo.
 *
 * A held source is not in the catalog at all. Otherwise it is let in when an
 * admin approves it on /dev, or by itself after HOLD_MS if skills.sh still lists it,
 * by which time a campaign has usually been reported and removed upstream.
 */
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export const HOLD_MIN_INSTALLS = 500;
export const HOLD_DAYS = 14;
const DAY_MS = 86_400_000;
export const HOLD_MS = HOLD_DAYS * DAY_MS;

export type SourceVerdict = "allowed" | "held" | "rejected";

/** What the public add flows say when a source is not allowed in. */
export function assertSourceAllowed(verdict: SourceVerdict): void {
  if (verdict === "rejected") {
    throw new ConvexError("This source was reviewed and won't be listed.");
  }
  if (verdict === "held") {
    throw new ConvexError(
      `This source is new and already has a lot of installs, so we're reviewing it before listing it. That takes up to ${HOLD_DAYS} days.`,
    );
  }
}

/** One row per source, keyed lowercase: GitHub names ignore case, so a decision
 *  about owner/repo has to cover owner/Repo too. */
export function findHold(ctx: QueryCtx, source: string) {
  return ctx.db
    .query("heldSources")
    .withIndex("by_source", (q) => q.eq("source", source.toLowerCase()))
    .unique();
}

/** The decision on record, without making a new one. */
export async function sourceVerdict(
  ctx: QueryCtx,
  source: string,
): Promise<SourceVerdict> {
  const record = await findHold(ctx, source);
  if (!record || record.status === "approved") return "allowed";
  return record.status;
}

/**
 * May this not-yet-listed skill in? Records a new hold as a side effect.
 * Call it only for a skill with no row, on paths where skills.sh (not an admin)
 * is vouching for the source.
 */
export async function holdNewSource(
  ctx: MutationCtx,
  skill: { source: string; skillId: string; installs: number },
): Promise<SourceVerdict> {
  const { source } = skill;
  const now = Date.now();
  const record = await findHold(ctx, source);

  if (record) {
    if (record.status === "approved") return "allowed";
    if (record.status === "rejected") return "rejected";
    if (now - record.heldAt < HOLD_MS) return "held";
    await ctx.db.patch(record._id, { status: "approved", decidedAt: now });
    return "allowed";
  }

  if (skill.installs < HOLD_MIN_INSTALLS) return "allowed";

  // Rows from public adds don't count: anyone could add one small skill first
  // and carry the rest of the repo past the hold.
  const known = await ctx.db
    .query("skills")
    .withIndex("by_source_skillId", (q) => q.eq("source", source))
    .filter((q) => q.eq(q.field("addedBy"), undefined))
    .first();
  if (known) return "allowed";

  // On a catalog being filled for the first time every source is new.
  const oldest = await ctx.db.query("skillSummaries").first();
  if (!oldest || now - oldest._creationTime < DAY_MS) return "allowed";

  await ctx.db.insert("heldSources", {
    source: source.toLowerCase(),
    status: "held",
    heldAt: now,
    skillId: skill.skillId,
    installs: skill.installs,
  });
  console.log(
    `Held new source ${source}: first seen with ${skill.installs} installs`,
  );
  return "held";
}

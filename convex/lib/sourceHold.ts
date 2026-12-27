/**
 * Holds back new sources that look fake: ones that show up already popular, and
 * groups of small ones run by the same person.
 *
 * A real new publisher starts small: we sync daily, so its first appearance
 * catches it with a handful of installs. A source we have never seen whose
 * skill already has hundreds is unusual, and it is what the Dec 2026 campaign
 * looked like (lib/blockedSources.ts). Measured on production over the eight
 * weeks to Dec 22 2026: 500+ installs on first sight describes all 521 campaign
 * sources and 54 of 1,457 legitimate ones, about one a day.
 *
 * The second rule is for many small fakes. Every small new GitHub source waits
 * until heldSources:checkAccounts, right after the sync, has asked GitHub when its
 * account was created. When SAME_DAY_ACCOUNTS of them share a day, all that are
 * still waiting are held, and only an admin can let them in. The rest are listed by the next sync, a day
 * later than before. On Dec 26 2026 one operator got 57 repos in with about 90
 * installs each, from 57 accounts created on Mar 11. Among 822 real publishers
 * first seen over six weeks, no more than 3 ever shared a day within a month. An
 * account GitHub no longer has is held too: all 488 in the Dec 2026 campaign are
 * gone, and 5 of those 822.
 *
 * No content is read. The cost is one small row per new source and two GitHub
 * lookups, about 20 sources a day.
 *
 * What it does not catch: a source that starts under the line and is inflated
 * later, an established repo that turns malicious, fakes whose accounts were
 * created on different days, or many small repos from one account.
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
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { isGitHubSource } from "./source";

export const HOLD_MIN_INSTALLS = 500;
export const HOLD_DAYS = 14;
const DAY_MS = 86_400_000;
export const HOLD_MS = HOLD_DAYS * DAY_MS;

/** Accounts created on one day, among sources first seen within SAME_DAY_WINDOW_MS. */
export const SAME_DAY_ACCOUNTS = 5;
export const SAME_DAY_WINDOW_MS = 30 * DAY_MS;

export type SourceVerdict = "allowed" | "held" | "rejected";

/** One row per source, keyed lowercase: GitHub names ignore case, so a decision
 *  about owner/repo has to cover owner/Repo too. */
export function findHold(ctx: QueryCtx, source: string) {
  return ctx.db
    .query("heldSources")
    .withIndex("by_source", (q) => q.eq("source", source.toLowerCase()))
    .unique();
}

/**
 * May this not-yet-listed skill in? Records a new hold as a side effect.
 * Call it only for a skill with no row, on paths where skills.sh (not an admin)
 * is vouching for the source.
 *
 * Copied in jobs/src/source-hold.ts for the move off Convex (plan 012). Until the
 * switch, a change to the rules here has to be made there too.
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
    if (record.sameDayBatch || now - record.heldAt < HOLD_MS) return "held";
    await ctx.db.patch(record._id, { status: "approved", decidedAt: now });
    return "allowed";
  }

  // A site has no account to check.
  const popular = skill.installs >= HOLD_MIN_INSTALLS;
  if (!popular && !isGitHubSource(source)) return "allowed";

  // Rows from the old public add page don't count: anyone could add one small
  // skill first and carry the rest of the repo past the hold.
  const known = await ctx.db
    .query("skills")
    .withIndex("by_source_skillId", (q) => q.eq("source", source))
    .filter((q) => q.eq(q.field("publicAdd"), undefined))
    .first();
  if (known) return "allowed";

  // On a catalog being filled for the first time every source is new.
  const oldest = await ctx.db.query("skillSummaries").first();
  if (!oldest || now - oldest._creationTime < DAY_MS) return "allowed";

  await ctx.db.insert("heldSources", {
    source: source.toLowerCase(),
    status: popular ? "held" : "unchecked",
    heldAt: now,
    skillId: skill.skillId,
    installs: skill.installs,
  });
  if (popular) {
    console.log(
      `Held new source ${source}: first seen with ${skill.installs} installs`,
    );
  }
  return "held";
}

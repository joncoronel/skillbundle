/**
 * Read API over the skill version archive.
 *
 * Public and unauthenticated on purpose. Version history is one of the few
 * things a skill's page here can show that skills.sh's cannot.
 *
 * ## Why nothing here returns file contents
 *
 * `ctx.storage.get()` (which reads bytes) is action-only in Convex; queries get
 * `ctx.storage.getUrl()`, which hands back a URL. That constraint happens to
 * produce the architecture you would want anyway: content never passes through a
 * query, so the browser (or a cached server function) fetches each version
 * straight from storage and the function pays no egress for a 15 KB file.
 *
 * It also suits the renderer. `@pierre/diffs` computes diffs client-side from
 * two full contents via `parseDiffFromFile(old, new)`, so the caller's job is to
 * fetch two URLs and hand over the strings. Nothing needs a patch computed
 * server-side, which is why none is stored — see the schema comment on
 * `skillVersions`.
 */
import { internalMutation, internalQuery, query } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { queueSkillPage } from "./lib/pageRevalidation";

/**
 * Timeline page size. Generous because entries are small and the common skill
 * has a handful of versions a year (~27% of the catalog changes per month, so a
 * typical row moves a few times annually). Active skills accumulate faster, so
 * this caps rather than assumes.
 */
const DEFAULT_VERSION_LIMIT = 50;
const MAX_VERSION_LIMIT = 200;

const DAY_MS = 24 * 60 * 60 * 1000;

/** One entry of a skill's timeline. */
const versionEntry = v.object({
  versionId: v.id("skillVersions"),
  changedAt: v.number(),
  syncHash: v.string(),
  previousSyncHash: v.optional(v.string()),
  frontmatterVersion: v.optional(v.string()),
  previousFrontmatterVersion: v.optional(v.string()),
  descriptionBefore: v.optional(v.string()),
  descriptionAfter: v.optional(v.string()),
  descriptionChanged: v.boolean(),
  contentChanged: v.boolean(),
  isBaseline: v.boolean(),
  rawBytes: v.number(),
  /**
   * Direct storage URL for this version's raw SKILL.md, frontmatter included.
   * Null if the blob has been removed. Callers fetch it themselves; see the
   * module header for why it is a URL rather than a string of content.
   */
  contentUrl: v.union(v.string(), v.null()),
});

async function toEntry(ctx: QueryCtx, row: Doc<"skillVersions">) {
  return {
    versionId: row._id,
    changedAt: row.changedAt,
    syncHash: row.syncHash,
    previousSyncHash: row.previousSyncHash,
    frontmatterVersion: row.frontmatterVersion,
    previousFrontmatterVersion: row.previousFrontmatterVersion,
    descriptionBefore: row.descriptionBefore,
    descriptionAfter: row.descriptionAfter,
    descriptionChanged: row.descriptionChanged,
    contentChanged: row.contentChanged,
    isBaseline: row.isBaseline,
    rawBytes: row.rawBytes,
    contentUrl: await ctx.storage.getUrl(row.rawStorageId),
  };
}

/** Resolve source+skillId through the ~1.3 KB summary, not the ~10 KB skills row. */
async function resolveSkillDocId(
  ctx: QueryCtx,
  source: string,
  skillId: string,
): Promise<Id<"skills"> | null> {
  const summary = await ctx.db
    .query("skillSummaries")
    .withIndex("by_source_skillId", (q) =>
      q.eq("source", source).eq("skillId", skillId),
    )
    .unique();
  return summary?.skillDocId ?? null;
}

/**
 * One skill's change timeline, newest first.
 *
 * An empty array is an ordinary, expected result, not an error: the archive only
 * began recording in Aug 2026, and a skill that has not changed since then has
 * no rows at all. The UI must read that as "no changes recorded yet" rather than
 * "no history exists", because the two look identical here and mean different
 * things to a reader.
 */
export const listForSkill = query({
  args: {
    source: v.string(),
    skillId: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(versionEntry),
  handler: async (ctx, { source, skillId, limit }) => {
    const skillDocId = await resolveSkillDocId(ctx, source, skillId);
    if (!skillDocId) return [];

    const take = Math.min(limit ?? DEFAULT_VERSION_LIMIT, MAX_VERSION_LIMIT);
    const rows = await ctx.db
      .query("skillVersions")
      .withIndex("by_skill_changedAt", (q) => q.eq("skillDocId", skillDocId))
      .order("desc")
      .take(take);

    return await Promise.all(rows.map((row) => toEntry(ctx, row)));
  },
});

/**
 * Diagnostic: what does a normal day of change actually look like?
 *
 * Read-only, no auth, safe to run against prod:
 *
 *   npx convex run skillVersions:changeRateHealth --prod
 *
 * `baselines` reads the backfill's progress, not the change rate. All-baselines
 * with zero real changes means the archive has not seen anything twice yet.
 */
export const changeRateHealth = internalQuery({
  args: { days: v.optional(v.number()) },
  returns: v.object({
    windows: v.array(
      v.object({
        endingDaysAgo: v.number(),
        rows: v.number(),
        realChanges: v.number(),
        baselines: v.number(),
        capped: v.boolean(),
      }),
    ),
  }),
  handler: async (ctx, { days }) => {
    // Deliberately bounded per window. Rows carry descriptions inline, so an
    // unbounded scan across a week would hit Convex's per-query byte ceiling
    // and fail rather than report.
    const PER_WINDOW_CAP = 4000;
    const windowCount = Math.min(Math.max(days ?? 7, 1), 14);
    const now = Date.now();
    const windows = [];

    for (let i = 0; i < windowCount; i++) {
      const end = now - i * DAY_MS;
      const start = end - DAY_MS;
      const rows = await ctx.db
        .query("skillVersions")
        .withIndex("by_changedAt", (q) =>
          q.gte("changedAt", start).lt("changedAt", end),
        )
        .take(PER_WINDOW_CAP);

      const baselines = rows.filter((r) => r.isBaseline).length;
      windows.push({
        endingDaysAgo: i,
        rows: rows.length,
        realChanges: rows.length - baselines,
        baselines,
        capped: rows.length === PER_WINDOW_CAP,
      });
    }

    return { windows };
  },
});

// ---------------------------------------------------------------------------
// WRITE PATH
//
// Moved here from skills.ts, which is 4.2k lines of sync pipeline. Nothing in
// either function needs pipeline context — they touch `skillVersions` and
// `_storage` and nothing else — so splitting the archive by CRUD verb meant a
// reader looking for "how does a version get written" had to find it inside the
// sync module. The action-side `archiveSkillVersion` stays in skills.ts,
// because storing a blob is action-only and that IS pipeline work.
// ---------------------------------------------------------------------------

/**
 * Pull `version` out of SKILL.md frontmatter, for the version archive's
 * timeline ("4.0.3 → 4.0.4" reads far better than a hash delta, and a major
 * bump is a real severity signal).
 *
 * Deliberately STRICT where `extractFrontmatterDescription` above is forgiving.
 * A description is prose that authors wrap, quote, and fold across lines, so its
 * parser has to cope with block scalars. A version is a short scalar on one line
 * or it is not a version. Matching anything looser would turn a malformed field
 * into a fake "version changed" event, and the entire value of this field is
 * that when it does report a bump, the bump is real.
 *
 * Returns null when absent, which is the common case — most skills declare no
 * version, so this enriches the timeline rather than carrying it.
 */
export function extractFrontmatterVersion(content: string): string | null {
  const match = content.match(/^---\s*\n([\s\S]*?)\n---/);
  if (!match) return null;
  const single = match[1].match(
    /^version:[ \t]*["']?([A-Za-z0-9][A-Za-z0-9.+_-]*)["']?[ \t]*$/m,
  );
  return single ? single[1].trim() : null;
}

/**
 * Append one row to the version archive, taking ownership of an already-stored
 * raw blob.
 *
 * Split from the content write on purpose: `ctx.storage.store` is action-only in
 * Convex, so the blob has to exist before this mutation runs, which means this
 * function is responsible for deleting it again on every path that decides not
 * to keep it. Every early return below does that.
 */
export const recordSkillVersion = internalMutation({
  args: {
    skillDocId: v.id("skills"),
    rawStorageId: v.id("_storage"),
    rawBytes: v.number(),
    syncHash: v.string(),
    previousSyncHash: v.optional(v.string()),
    frontmatterVersion: v.optional(v.string()),
    descriptionBefore: v.optional(v.string()),
    descriptionAfter: v.optional(v.string()),
    descriptionChanged: v.boolean(),
    contentChanged: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const skill = await ctx.db.get(args.skillDocId);
    if (!skill) {
      // Row deleted between the content write and this call. Drop the blob
      // rather than orphan it — nothing would ever reference it again, and file
      // storage has no reaper of its own.
      await ctx.storage.delete(args.rawStorageId);
      return null;
    }

    const latest = await ctx.db
      .query("skillVersions")
      .withIndex("by_skill_changedAt", (q) =>
        q.eq("skillDocId", args.skillDocId),
      )
      .order("desc")
      .first();

    // Idempotency. `fetchSkillContent` retries up to three times, and the whole
    // content chain can be re-triggered by hand from /dev, so the same hash can
    // legitimately arrive twice. Without this guard a retry writes a duplicate
    // row and a phantom "changed" event — precisely the noise that PRODUCT.md's
    // "earn every alert" principle exists to prevent.
    if (latest && latest.syncHash === args.syncHash) {
      await ctx.storage.delete(args.rawStorageId);
      return null;
    }

    // A baseline is a STARTING POINT, not an event, so it cannot carry a
    // description CHANGE either — there is no earlier description for the
    // description to have moved from.
    //
    // The two content writers infer `descriptionChanged` by comparing the file
    // against the live skills row (`updateDescription`, `updateSkillFromDetail`).
    // For a row whose first content is only now arriving that comparison is
    // `undefined !== "..."`, which is true, so the archive got a first row
    // badged "Description changed" with a before-value of None. That is our own
    // two-step ingest showing through: the add writes the row, the content chain
    // fills it in later. Nothing upstream changed.
    //
    // The one-time baseline backfill (skills.ts) already got this right by
    // hardcoding `descriptionChanged: false` with no `descriptionBefore`, which
    // is why a skill it covered shows a bare "Earliest recorded version" while a
    // skill added after it showed the None-to-something block. Deriving both
    // fields from the flag here is what stops those two paths from disagreeing.
    //
    // Only the two REAL baselines are affected. A first archived row that is a
    // genuine detected change (every well-known source — see the flag comment
    // below) has a `previousSyncHash`, so it keeps its description change.
    const isBaseline = latest === null && args.previousSyncHash === undefined;

    // The History tab lists versions. Queued here as well as by the content
    // write, because this runs in its own transaction after it: a drain in
    // between would rebuild the page without this row.
    await queueSkillPage(ctx, skill.source, skill.skillId);

    await ctx.db.insert("skillVersions", {
      skillDocId: args.skillDocId,
      source: skill.source,
      skillId: skill.skillId,
      changedAt: Date.now(),
      syncHash: args.syncHash,
      previousSyncHash: args.previousSyncHash,
      rawStorageId: args.rawStorageId,
      rawBytes: args.rawBytes,
      frontmatterVersion: args.frontmatterVersion,
      // Read off the predecessor row rather than passed in by the caller: the
      // caller knows what the file says now, only the archive knows what it said
      // last time.
      previousFrontmatterVersion: latest?.frontmatterVersion,
      descriptionBefore: isBaseline ? undefined : args.descriptionBefore,
      descriptionAfter: args.descriptionAfter,
      descriptionChanged: isBaseline ? false : args.descriptionChanged,
      contentChanged: args.contentChanged,
      // A baseline is a STARTING POINT, not an event: the first copy we ever
      // took of a file we had no prior record of. Both halves of that matter.
      //
      // `latest === null` alone was wrong, and it cost every well-known source
      // one change. The one-time backfill covered GitHub skills only
      // (`listSkillsNeedingBaseline` filters on `isGitHubSource && skillMdUrl`),
      // so a well-known skill still has an empty archive while its skills row
      // has carried a `syncHash` since long before the archive existed. Its
      // first archived row is therefore a genuine detected change — and calling
      // that a baseline hid it, because the feed drops baselines.
      //
      // `previousSyncHash` is the discriminator, and the callers already supply
      // it: both content writers pass the hash the skills row held before this
      // write, so it is set exactly when a previous copy existed. The backfill
      // passes none, and neither does a skill's genuine first content fetch.
      // Those two are the real baselines.
      //
      // This deliberately decouples the flag from "has a predecessor blob": a
      // first-row real change now reports as a change while still having no
      // blob to diff against. Both readers already cope. `descriptionBefore`
      // comes off the live skills row rather than the archive, and the timeline
      // anchors on `isBaseline || !previous` (skill-history.tsx) rather than on
      // the flag alone.
      isBaseline,
    });

    return null;
  },
});

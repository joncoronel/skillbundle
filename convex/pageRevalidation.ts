/**
 * Drains the skill-page queue (`pendingRevalidations`, filled by
 * `queueSkillPage` in lib/pageRevalidation.ts) to the site's /api/revalidate.
 *
 * Runs from a cron every 10 minutes. Each run sends up to BATCH tags per
 * request and deletes those rows only once the site has accepted them, so a
 * failed request is retried on the next run instead of lost. That is the
 * "publish owed" retry TODO.md asked for in Aug 2026: before, a failed
 * catalog-wide ping was simply gone.
 *
 * On a deployment where SITE_REVALIDATE_URL is unset there is no site to
 * clear, so the rows are deleted without sending anything.
 *
 * Cost: one function call per batch. A few thousand changed skills a day is
 * roughly 10-30 calls. A purged page is rebuilt only when someone next opens
 * it.
 */
import { v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { revalidateSkillPages } from "./lib/revalidate";
import { skillPageTag } from "../src/lib/cache-tags";

// The route accepts up to 500 (src/routes/api/revalidate.ts). 200 keeps one
// request small: the route purges in calls of 100 tags, against a Workers
// Cache purge limit of 5 calls a minute.
const BATCH = 200;
// A backlog (e.g. after a mass delisting) drains in follow-up runs scheduled
// back to back, up to this many per cron tick. Each batch is 2 purge calls,
// so 8 x 2 = 16 against the purge burst of 25, leaving room for the sync's
// site-tag pings and clearNow. The 10-minute tick refills 50 calls at 5 a
// minute, so a backlog drains 1,600 pages a tick, about 9,600 an hour.
const MAX_BATCHES_PER_RUN = 8;

export const nextBatch = internalQuery({
  args: { limit: v.number() },
  returns: v.array(
    v.object({
      _id: v.id("pendingRevalidations"),
      tag: v.string(),
      queuedAt: v.optional(v.number()),
    }),
  ),
  handler: async (ctx, { limit }) => {
    const rows = await ctx.db.query("pendingRevalidations").take(limit);
    return rows.map(({ _id, tag, queuedAt }) => ({ _id, tag, queuedAt }));
  },
});

export const deleteBatch = internalMutation({
  args: {
    sent: v.array(
      v.object({
        _id: v.id("pendingRevalidations"),
        queuedAt: v.optional(v.number()),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { sent }) => {
    for (const { _id, queuedAt } of sent) {
      const row = await ctx.db.get(_id);
      // Gone: two drains overlapped. Re-stamped: the page changed again
      // while this batch was in flight, so it needs another clear.
      if (row && row.queuedAt === queuedAt) await ctx.db.delete(_id);
    }
    return null;
  },
});

/**
 * Clear specific skill pages now, outside the queue. For the add paths: the
 * person who just added a skill is waiting on its page, and a drain would send
 * the oldest queued rows first. The queued row for the same page stays and is
 * cleared again by the cron, which is harmless.
 */
export const clearNow = internalAction({
  args: { source: v.string(), skillId: v.string() },
  returns: v.null(),
  handler: async (_ctx, { source, skillId }) => {
    await revalidateSkillPages([skillPageTag(source, skillId)]);
    return null;
  },
});

export const drain = internalAction({
  args: { batches: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { batches = 0 }) => {
    const rows = await ctx.runQuery(internal.pageRevalidation.nextBatch, {
      limit: BATCH,
    });
    if (rows.length === 0) return null;

    const outcome = await revalidateSkillPages(rows.map((r) => r.tag));
    if (outcome === "failed") return null; // keep the rows; the next tick retries

    await ctx.runMutation(internal.pageRevalidation.deleteBatch, {
      sent: rows.map(({ _id, queuedAt }) => ({ _id, queuedAt })),
    });
    if (outcome === "sent") {
      console.log(`Cleared ${rows.length} skill page(s) on the site`);
    }
    if (rows.length === BATCH && batches + 1 < MAX_BATCHES_PER_RUN) {
      await ctx.scheduler.runAfter(0, internal.pageRevalidation.drain, {
        batches: batches + 1,
      });
    }
    return null;
  },
});

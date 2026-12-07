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
 * Outside production SITE_REVALIDATE_URL is unset and there is no site to
 * clear, so the rows are deleted without sending anything.
 *
 * Cost: one function call per batch. A few thousand changed skills a day is
 * roughly 10-30 calls, against ISR writes that only happen when someone opens
 * a cleared page.
 */
import { v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { revalidateSkillPages } from "./lib/revalidate";

// The route accepts up to 500 (app/api/revalidate/route.ts). 200 keeps one
// request small and its revalidateTag loop short.
const BATCH = 200;
// A backlog (e.g. after a mass delisting) drains in follow-up runs scheduled
// back to back, up to this many per cron tick.
const MAX_BATCHES_PER_RUN = 25;

export const nextBatch = internalQuery({
  args: { limit: v.number() },
  returns: v.array(
    v.object({ _id: v.id("pendingRevalidations"), tag: v.string() }),
  ),
  handler: async (ctx, { limit }) => {
    const rows = await ctx.db.query("pendingRevalidations").take(limit);
    return rows.map(({ _id, tag }) => ({ _id, tag }));
  },
});

export const deleteBatch = internalMutation({
  args: { ids: v.array(v.id("pendingRevalidations")) },
  returns: v.null(),
  handler: async (ctx, { ids }) => {
    for (const id of ids) {
      // A row can already be gone if two drains overlapped.
      if (await ctx.db.get(id)) await ctx.db.delete(id);
    }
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
      ids: rows.map((r) => r._id),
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

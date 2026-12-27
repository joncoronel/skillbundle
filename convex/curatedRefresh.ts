// ---------------------------------------------------------------------------
// Curated refresh
// ---------------------------------------------------------------------------
//
// Curated skills that aren't on the leaderboard get their installs ONLY from
// syncCurated, which deliberately doesn't write them (the curated endpoint's
// install number is unreliable). So their count freezes and their install chart
// stops. reconcile can't help: syncCurated stamps lastSeenInApi daily, so they're
// never "stale."
//
// This weekly pass detail-refreshes the healthy ones (detail is reliable for
// live skills): updates installs, writes a day-pinned snapshot, stamps
// lastSeenInApi. Skips dead aliases (detail's count is unreliable for a renamed
// repo's old name).
//
// It takes every curated skill the leaderboard walk hasn't counted for three days.
// Not by installRank, which outlives a place on the list: until Dec 2026 that left
// 322 skills refreshed by nobody. And not the ones on the list: for a few of them the
// detail count is far too low, and on Dec 27 2026 it replaced 111,055 with 34,878.
//
// Why a separate job and not folded into reconcile (it's tempting — both find
// healthy off-board skills and refresh them through the same drainRefreshBatch):
// the two are driven by *different triggers that must stay distinct*. reconcile
// discovers work by staleness (lastSeenInApi < cutoff). syncCurated stamps
// lastSeenInApi daily as a PRESENCE signal — "still in the official curated feed"
// — which is what protects a curated row from the 30-day delist even when its
// detail endpoint is momentarily 404/broke. That stamp is exactly what hides
// these rows from reconcile's staleness scan. We can't drop it to let reconcile
// own them: reconcile only stamps rows it successfully detail-refreshes, so a
// curated skill with a broken detail endpoint would wrongly delist despite still
// being officially curated. Decoupling the refresh trigger from the presence
// stamp requires a separate discovery (this job) — folding it in would either
// change that delist semantics or move this query into reconcile, not delete it.

import { internalAction, internalQuery } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { revalidateSiteTag } from "./lib/revalidate";
import { appDay } from "./lib/appDay";
import { drainRefreshBatch } from "./lib/detailRefresh";
import { isDeadRenamedAlias } from "./lib/source";
import { summaryRefreshHealthy } from "./lib/skillHealth";
import { maxIterForRows, CATALOG_MAX_ROWS } from "./lib/pagination";

/** A few nights and not one, because a walk can stop partway. Under a week, or this
 *  job's own count from last Sunday would keep a skill out. */
const COUNTED_WITHIN_DAYS = 3;
const CURATED_REFRESH_PAGE = 100;
// Drain backstop. ~7,000 curated skills are ~70 pages, far below this.
const CURATED_MAX_ITER = maxIterForRows(CATALOG_MAX_ROWS, CURATED_REFRESH_PAGE);

export const listCuratedToRefresh = internalQuery({
  // `day` is the run's, a Sunday. The walk a few hours earlier filed its counts
  // under the day before (lib/appDay.ts), so that is the first of the three days.
  args: { cursor: v.optional(v.string()), day: v.string() },
  handler: async (ctx, { cursor, day }) => {
    const since = new Date(Date.parse(day) - COUNTED_WITHIN_DAYS * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const isCounted = async (skillDocId: Id<"skills">) =>
      (await ctx.db
        .query("skillSnapshots")
        .withIndex("by_skill_day", (q) =>
          q.eq("skillDocId", skillDocId).gte("day", since),
        )
        .first()) !== null;
    const result = await ctx.db
      .query("skillSummaries")
      .withIndex("by_curatedOwner", (q) => q.gt("curatedOwner", ""))
      .paginate(
        cursor
          ? { numItems: CURATED_REFRESH_PAGE, cursor }
          : { numItems: CURATED_REFRESH_PAGE, cursor: null },
      );
    const healthy = result.page
      .filter((s) => !s.isDelisted)
      .filter((s) => summaryRefreshHealthy(s))
      .filter((s) => !isDeadRenamedAlias(s));
    const counted = await Promise.all(
      healthy.map((s) => isCounted(s.skillDocId)),
    );
    const items = healthy
      .filter((_, i) => !counted[i])
      .map((s) => ({
        source: s.source,
        skillId: s.skillId,
        name: s.name,
        isDuplicate: s.isDuplicate ?? false,
      }));
    return { items, nextCursor: result.continueCursor, isDone: result.isDone };
  },
});

export const refreshCuratedSkills = internalAction({
  args: {
    cursor: v.optional(v.string()),
    iteration: v.optional(v.number()),
    day: v.optional(v.string()),
    // Whether any page of this run refreshed something.
    refreshedAny: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ refreshed: number; gone: number; done: boolean }> => {
    const day = args.day ?? appDay(Date.now() - 60 * 60 * 1000);
    const iteration = args.iteration ?? 0;

    const page = await ctx.runQuery(
      internal.curatedRefresh.listCuratedToRefresh,
      { cursor: args.cursor, day },
    );

    const { refreshed, gone, rateLimitedAfter } = await drainRefreshBatch(
      ctx,
      page.items,
      { day, leaderboard: "curated" },
    );

    const refreshedAny = (args.refreshedAny ?? false) || refreshed > 0;

    if (rateLimitedAfter !== undefined) {
      await ctx.scheduler.runAfter(
        rateLimitedAfter * 1000,
        internal.curatedRefresh.refreshCuratedSkills,
        {
          cursor: args.cursor,
          iteration: iteration + 1,
          day,
          refreshedAny,
        },
      );
      return { refreshed, gone, done: false };
    }

    if (!page.isDone && iteration < CURATED_MAX_ITER) {
      await ctx.scheduler.runAfter(
        0,
        internal.curatedRefresh.refreshCuratedSkills,
        {
          cursor: page.nextCursor,
          iteration: iteration + 1,
          day,
          refreshedAny,
        },
      );
      return { refreshed, gone, done: false };
    }

    // Once, at the end: this clears every listing page, and there are ~70 pages of
    // skills in a run.
    if (refreshedAny) await revalidateSiteTag("skill-sync");
    console.log(`refreshCuratedSkills: done (iteration ${iteration})`);
    return { refreshed, gone, done: page.isDone };
  },
});

import { useQuery } from "@tanstack/react-query";
import { insightsQuery } from "@/lib/live-queries";
import type { SkillInsights } from "@/lib/catalog-types";

/**
 * A skill's install count, rank and daily snapshots, loaded in the browser
 * rather than baked into the cached page. `undefined` until it arrives; the
 * caller shows a skeleton, never a guessed or stale number.
 *
 * Why in the browser (Dec 2026, plans/010-skill-page-cache.md): these numbers
 * move daily for most skills. Inside the cached skill page they would force a
 * daily rebuild of every page anyone opened; on Next and Vercel those rebuilds
 * (ISR writes) were most of the bill. A request-time Suspense hole was built
 * and measured too, on Vercel. It showed the number sooner on a first visit,
 * but ran a function on every request, crawlers included, and some bots got a
 * full page render; estimated at $4-13 a month more. Here, a crawler that
 * doesn't run JavaScript costs nothing, and a visitor costs one small Convex
 * query, or on a D1 build one request that is usually cached.
 *
 * Going back to a skill within `gcTime` of leaving it shows the numbers at once. 30
 * minutes rather than the default 5, because a count changes once a day.
 * - Convex: the subscription stays open for that long, so the data is never stale and
 *   nothing is fetched again.
 * - D1: after 5 minutes, coming back or focusing the window also asks again in the
 *   background (`fromServer` in src/lib/live-queries.ts).
 *
 * `limit` caps the snapshots. The record card passes
 * RECORD_CARD_SNAPSHOTS; the Stats tab omits it for the full 90 days.
 */
export function useLiveInsights(
  source: string,
  skillId: string,
  limit?: number,
): LiveResult<SkillInsights> {
  const { data, isLoadingError } = useQuery({
    ...insightsQuery({ source, skillId }, limit),
    gcTime: LIVE_GC_TIME,
  });
  return { data, failed: isLoadingError };
}

/**
 * What the live hooks return. `failed` means there is nothing to show: the first load
 * failed. If only a later refresh did, `data` is still there and `failed` stays false.
 * On Convex that is a function error (it reconnects on its own), and on D1 a request
 * that failed all its retries. Callers
 * show a short line instead of the skeleton, which would otherwise pulse
 * forever, and keep it local rather than throwing to the page's error
 * boundary, so one missing number doesn't blank the whole skill page.
 */
export type LiveResult<T> = { data: T | undefined; failed: boolean };

/** How long a live query's data stays cached after its page unmounts. */
export const LIVE_GC_TIME = 30 * 60_000;

/**
 * Enough snapshots for the record card's week gain and sparkline: they need
 * the snapshot at or before 7 days before the latest, and 30 leaves room for
 * days the sync missed.
 */
export const RECORD_CARD_SNAPSHOTS = 30;

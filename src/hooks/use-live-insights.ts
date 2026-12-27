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
 * query.
 *
 * On a D1 build it is one cached request instead (src/lib/live-queries.ts), and all
 * that follows about Convex doesn't apply.
 *
 * Caching, per the Convex + TanStack Query docs: Convex data is never stale,
 * so `staleTime` and the refetch options don't apply. After the page unmounts,
 * the subscription and its data stay for `gcTime`, so going back to a skill
 * within that window shows the numbers at once with no new query. 30 minutes
 * rather than the default 5: an idle subscription only re-runs when the count
 * changes, which is once a day. A hard reload starts a fresh cache and fetches
 * again.
 *
 * `limit` caps the snapshots read (see `getInsights`). The record card passes
 * RECORD_CARD_SNAPSHOTS; the Stats tab omits it for the full 90 days.
 */
export function useLiveInsights(
  source: string,
  skillId: string,
  limit?: number,
): LiveResult<SkillInsights> {
  const { data, isError } = useQuery({
    ...insightsQuery({ source, skillId }, limit),
    gcTime: LIVE_GC_TIME,
  });
  return { data, failed: isError };
}

/**
 * What the live hooks return. `failed` is a Convex function error (a dropped
 * connection is not one: Convex reconnects and retries on its own). Callers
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

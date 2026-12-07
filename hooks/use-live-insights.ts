"use client";

import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import type { SkillInsights } from "@/components/skill-chart-shared";

/**
 * A skill's install count, rank and daily snapshots, loaded in the browser
 * rather than baked into the cached page. `undefined` until it arrives; the
 * caller shows a skeleton, never a guessed or stale number.
 *
 * Why in the browser (Dec 2026, plans/010-skill-page-cache.md): these numbers
 * move daily for most skills. Inside the cached skill page they forced a daily
 * rebuild of every page anyone opened, and those rebuilds (ISR writes) were
 * most of the Vercel bill. A request-time Suspense hole was built and measured
 * too. It shows the number sooner on a first visit, but runs a Vercel function
 * on every request, crawlers included, and some bots get a full page render;
 * estimated at $4-13 a month more. Here, a crawler that doesn't run
 * JavaScript costs nothing, and a visitor costs one small Convex query.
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
): SkillInsights | undefined {
  const { data } = useQuery({
    ...convexQuery(api.skills.getInsights, { source, skillId, limit }),
    gcTime: 30 * 60_000,
  });
  return data;
}

/**
 * Enough snapshots for the record card's week gain and sparkline: they need
 * the snapshot at or before 7 days before the latest, and 30 leaves room for
 * days the sync missed.
 */
export const RECORD_CARD_SNAPSHOTS = 30;

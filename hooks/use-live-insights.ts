"use client";

import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import type { SkillInsights } from "@/components/skill-chart-shared";

/**
 * A skill's install count, rank and daily snapshots, loaded live in the
 * browser rather than baked into the cached page.
 *
 * Why (Dec 2026, plans/010-skill-page-cache.md): these numbers move daily for
 * most skills. While they sat inside the cached skill page, every visited page
 * was rebuilt every day, and those rebuilds were most of the Vercel bill. With
 * them here, the page is rebuilt only when something else on it changes.
 *
 * Until the query answers (and in the server HTML), `insights` falls back to
 * `fallbackInstalls`, the install count on the cached skill row, which can be
 * days old, with no snapshots and no rank. `isLive` says which one this is, so
 * callers can show placeholders for the parts the fallback lacks instead of
 * "no history yet".
 *
 * Crawlers mostly don't run JavaScript, so they see the fallback count and
 * cost nothing here. A real visit costs one small Convex query.
 */
export function useLiveInsights(
  source: string,
  skillId: string,
  fallbackInstalls: number | null,
): { insights: SkillInsights; isLive: boolean } {
  const { data } = useQuery({
    ...convexQuery(api.skills.getInsights, { source, skillId }),
    // Counts change once a day; no need to refetch on every focus.
    staleTime: 10 * 60_000,
  });
  if (data) return { insights: data, isLive: true };
  return {
    insights: { snapshots: [], installs: fallbackInstalls, installRank: null },
    isLive: false,
  };
}

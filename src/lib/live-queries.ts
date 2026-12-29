import type { UseQueryOptions } from "@tanstack/react-query";
import type {
  CompareInsights,
  LeaderboardRow,
  SkillAudits,
  SkillCopiesData,
  SkillDetail,
  SkillInsights,
  SkillListRow,
  SkillRef,
} from "@/lib/catalog-types";
import type { WellKnownIndexes } from "@/lib/install-commands";
import {
  fetchAudits,
  fetchCompareInsights,
  fetchCopies,
  fetchInsights,
  fetchLeaderboard,
  fetchSimilar,
  fetchSkill,
  fetchWellKnownIndexes,
} from "@/server/live";

/** What components load in the browser, as options for `useQuery`. Each is a cached
 *  request to our own server. */

type LiveQuery<T> = Pick<
  UseQueryOptions<T, Error, T>,
  "queryKey" | "queryFn" | "staleTime" | "select"
>;

function live<T>(
  key: readonly unknown[],
  queryFn: () => Promise<T>,
): LiveQuery<T> {
  return {
    queryKey: ["live", ...key],
    queryFn,
    // The server's copy is up to an hour old anyway.
    staleTime: 5 * 60_000,
  };
}

export const insightsQuery = (ref: SkillRef) =>
  live<SkillInsights>(["insights", ref], () => fetchInsights({ data: ref }));

export const compareInsightsQuery = (refs: SkillRef[]) =>
  live<CompareInsights>(["compare-insights", refs], () =>
    fetchCompareInsights({ data: refs }),
  );

/** A whole skill with its text, for a compare column and the side panel. */
export const skillQuery = (ref: SkillRef) =>
  live<SkillDetail | null>(["skill", ref], () => fetchSkill({ data: ref }));

export const auditsQuery = (ref: SkillRef) =>
  live<SkillAudits | null>(["audits", ref], () => fetchAudits({ data: ref }));

export const copiesQuery = (ref: SkillRef) =>
  live<SkillCopiesData>(["copies", ref], () => fetchCopies({ data: ref }));

/** Skills that do much the same. */
export const similarQuery = (ref: SkillRef) =>
  live<SkillListRow[]>(["similar", ref], () => fetchSimilar({ data: ref }));

export const hotQuery = () =>
  live<LeaderboardRow[]>(["leaderboard", "hot"], () =>
    fetchLeaderboard({ data: "hot" }),
  );

export const trendingQuery = () =>
  live<LeaderboardRow[]>(["leaderboard", "trending"], () =>
    fetchLeaderboard({ data: "trending" }),
  );

export const wellKnownQuery = (sources: string[]) =>
  live<WellKnownIndexes>(["well-known", sources], () =>
    fetchWellKnownIndexes({ data: sources }),
  );

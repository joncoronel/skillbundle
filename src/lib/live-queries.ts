import type { UseQueryOptions } from "@tanstack/react-query";
import type {
  CompareInsights,
  LeaderboardRow,
  SkillAudits,
  SkillCopiesData,
  SkillDetail,
  SkillInsights,
  SkillRef,
} from "@/lib/catalog-types";
import type { WellKnownIndexes } from "@/lib/install-commands";
import {
  fetchAudits,
  fetchCompareInsights,
  fetchCopies,
  fetchInsights,
  fetchLeaderboard,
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
  select?: (data: T) => T,
): LiveQuery<T> {
  return {
    queryKey: ["live", ...key],
    queryFn,
    ...(select && { select }),
    // The server's copy is up to an hour old anyway.
    staleTime: 5 * 60_000,
  };
}

export const insightsQuery = (ref: SkillRef, limit?: number) =>
  live<SkillInsights>(
    ["insights", ref],
    () => fetchInsights({ data: ref }),
    // One request serves every limit, so it is cut here.
    limit === undefined
      ? undefined
      : (d) => ({ ...d, snapshots: d.snapshots.slice(-limit) }),
  );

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

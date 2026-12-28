import type { UseQueryOptions } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { ConvexReactClient } from "convex/react";
import type {
  FunctionArgs,
  FunctionReference,
  FunctionReturnType,
} from "convex/server";
import { api } from "@convex/_generated/api";
import { USE_D1 } from "@/lib/backend";
import type {
  CompareInsights,
  LeaderboardRow,
  PopularPage,
  SkillAudits,
  SkillCopiesData,
  SkillDetail,
  SkillInsights,
  SkillRef,
} from "@/lib/catalog-types";
import { HOT_ROWS, POPULAR_ROWS, TRENDING_ROWS } from "@/lib/list-sizes";
import type { WellKnownIndexes } from "@/lib/install-commands";
import {
  fetchAudits,
  fetchCompareInsights,
  fetchCopies,
  fetchInsights,
  fetchLeaderboard,
  fetchPopular,
  fetchSkill,
  fetchWellKnownIndexes,
} from "@/server/live";

/**
 * What components load in the browser, as options for `useQuery`. Each picks the
 * database this build reads (src/lib/backend.ts): a live Convex subscription, or a
 * cached request to our own server.
 */

type LiveQuery<T> = Pick<
  UseQueryOptions<unknown, Error, T>,
  "queryKey" | "queryFn" | "staleTime" | "select"
>;

/** `select` turns Convex's answer into the shape D1 gives. */
function fromConvex<Q extends FunctionReference<"query">, T>(
  query: Q,
  args: FunctionArgs<Q>,
  select: (data: FunctionReturnType<Q>) => T,
): LiveQuery<T> {
  return {
    ...convexQuery(query as FunctionReference<"query">, args),
    select,
  } as LiveQuery<T>;
}

function fromServer<T>(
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
  } as LiveQuery<T>;
}

export function insightsQuery(
  ref: SkillRef,
  limit?: number,
): LiveQuery<SkillInsights> {
  return USE_D1
    ? fromServer<SkillInsights>(
        ["insights", ref],
        () => fetchInsights({ data: ref }),
        // One request serves every limit, so it is cut here.
        limit === undefined
          ? undefined
          : (d) => ({ ...d, snapshots: d.snapshots.slice(-limit) }),
      )
    : fromConvex(api.skills.getInsights, { ...ref, limit }, (d) => d);
}

export function compareInsightsQuery(
  refs: SkillRef[],
): LiveQuery<CompareInsights> {
  return USE_D1
    ? fromServer(["compare-insights", refs], () =>
        fetchCompareInsights({ data: refs }),
      )
    : fromConvex(api.skills.getCompareInsights, { refs }, (d) => d);
}

/** A whole skill, for a compare column. */
export function skillQuery(
  ref: SkillRef,
): LiveQuery<Omit<SkillDetail, "createdAt"> | null> {
  return USE_D1
    ? fromServer(["skill", ref], () => fetchSkill({ data: ref }))
    : fromConvex(api.skills.getBySourceAndSkillId, ref, (d) => d);
}

/** Only a skill's text, for the side panel. On D1 it's the same request as above. */
export function skillTextQuery(
  ref: SkillRef,
): LiveQuery<{ content?: string | null; skillMdUrl?: string | null } | null> {
  return USE_D1
    ? skillQuery(ref)
    : fromConvex(api.skills.getContent, ref, (d) => d);
}

export function auditsQuery(ref: SkillRef): LiveQuery<SkillAudits | null> {
  return USE_D1
    ? fromServer(["audits", ref], () => fetchAudits({ data: ref }))
    : fromConvex(
        api.audits.getBySourceAndSkillId,
        ref,
        (d) => d?.audits ?? null,
      );
}

export function copiesQuery(ref: SkillRef): LiveQuery<SkillCopiesData> {
  return USE_D1
    ? fromServer(["copies", ref], () => fetchCopies({ data: ref }))
    : fromConvex(api.duplicates.getSkillCopies, ref, (d) => d);
}

export function hotQuery(): LiveQuery<LeaderboardRow[]> {
  return USE_D1
    ? fromServer(["leaderboard", "hot"], () =>
        fetchLeaderboard({ data: "hot" }),
      )
    : fromConvex(api.leaderboards.listHot, { limit: HOT_ROWS }, (d) => d);
}

export function trendingQuery(): LiveQuery<LeaderboardRow[]> {
  return USE_D1
    ? fromServer(["leaderboard", "trending"], () =>
        fetchLeaderboard({ data: "trending" }),
      )
    : fromConvex(
        api.leaderboards.listTrending,
        { paginationOpts: { numItems: TRENDING_ROWS, cursor: null } },
        (d) => d.page,
      );
}

export function wellKnownQuery(sources: string[]): LiveQuery<WellKnownIndexes> {
  return USE_D1
    ? fromServer(["well-known", sources], () =>
        fetchWellKnownIndexes({ data: sources }),
      )
    : fromConvex(api.wellKnown.wellKnownSkillNames, { sources }, (d) => d);
}

/** The popular list after the home page's own first page, which gave the cursor. */
export function fetchPopularPage(
  convex: ConvexReactClient,
  cursor: string | null,
): Promise<PopularPage> {
  return USE_D1
    ? fetchPopular({ data: cursor ?? "" })
    : convex.query(api.skills.listPopularSkills, {
        paginationOpts: { numItems: POPULAR_ROWS, cursor },
      });
}

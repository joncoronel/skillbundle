import { queryOptions } from "@tanstack/react-query";
import {
  getCategoryCounts,
  getCategorySkills,
  getCuratedOwners,
  getHomePopular,
} from "../server/catalog";

/** The catalog pages' data as React Query entries (see src/server/catalog.ts). */

const staleTime = 5 * 60_000;

export const homePopularQuery = () =>
  queryOptions({
    queryKey: ["home-popular"],
    queryFn: () => getHomePopular(),
    staleTime,
  });

export const curatedOwnersQuery = () =>
  queryOptions({
    queryKey: ["curated-owners"],
    queryFn: () => getCuratedOwners(),
    staleTime,
  });

export const categoryCountsQuery = () =>
  queryOptions({
    queryKey: ["category-counts"],
    queryFn: () => getCategoryCounts(),
    staleTime,
  });

export const categorySkillsQuery = (slug: string) =>
  queryOptions({
    queryKey: ["category-skills", slug],
    queryFn: () => getCategorySkills({ data: slug }),
    staleTime,
  });

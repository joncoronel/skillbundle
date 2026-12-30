import { useEffect } from "react";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useFacetScope } from "@/components/explorer-state";
import { INSTALL_STEPS } from "@/lib/install-steps";
import {
  countByInstalls,
  listFacetCounts,
  type FacetScope,
} from "@/lib/search/typesense";

/**
 * How many skills each choice in a filter would leave. They're asked for as soon as the
 * results are there, so a filter opens with them (`useReadyFilterCounts`).
 */
const CACHE = {
  staleTime: 5 * 60_000,
  // Longer than they're fresh: old numbers while new ones load are better than none.
  gcTime: 30 * 60_000,
};

const countsByValue = async (
  field: "tags" | "worstAuditStatus",
  opts: { scope: FacetScope; signal: AbortSignal },
) =>
  new Map((await listFacetCounts(field, opts)).map((c) => [c.value, c.count]));

export const categoryCounts = (scope: FacetScope) =>
  queryOptions({
    queryKey: ["typesense-category-counts", scope],
    queryFn: ({ signal }) => countsByValue("tags", { scope, signal }),
    ...CACHE,
  });

export const verdictCounts = (scope: FacetScope) =>
  queryOptions({
    queryKey: ["typesense-verdict-counts", scope],
    queryFn: ({ signal }) =>
      countsByValue("worstAuditStatus", { scope, signal }),
    ...CACHE,
  });

export const installCounts = (scope: FacetScope) =>
  queryOptions({
    queryKey: ["typesense-install-counts", scope],
    queryFn: ({ signal }) => countByInstalls(INSTALL_STEPS, { scope, signal }),
    ...CACHE,
  });

/** The publishers with the most matches, or the ones `query` is the start of. */
export const publisherCounts = (query: string, scope: FacetScope) =>
  queryOptions({
    queryKey: ["typesense-owners", query, scope] as const,
    queryFn: ({ signal }) =>
      listFacetCounts("owner", {
        scope,
        facetQuery: query || undefined,
        signal,
      }),
    ...CACHE,
  });

/** Has every filter's counts there before it's opened. `areResultsIn` keeps it from
 *  asking on the way to a search, and from getting ahead of the results. */
export function useReadyFilterCounts(areResultsIn: boolean) {
  const queryClient = useQueryClient();
  const categories = useFacetScope("categories");
  const owners = useFacetScope("owners");
  const verdicts = useFacetScope("verdicts");
  const installs = useFacetScope("installs");
  useEffect(() => {
    if (!areResultsIn) return;
    // Each of these does nothing while what it has is fresh.
    void queryClient.prefetchQuery(categoryCounts(categories));
    void queryClient.prefetchQuery(publisherCounts("", owners));
    void queryClient.prefetchQuery(verdictCounts(verdicts));
    void queryClient.prefetchQuery(installCounts(installs));
  }, [areResultsIn, queryClient, categories, owners, verdicts, installs]);
}

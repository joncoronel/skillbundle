import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import {
  searchSkills,
  type SkillFilters,
  type SkillHit,
  type SkillSearchResult,
  type SkillSort,
} from "@/lib/search/typesense";
import { searchResultCache } from "@/hooks/use-debounced-query-value";

const PER_PAGE = 30;

/**
 * The React Query key for one catalog search state. Exported so components
 * above the hook (SkillExplorer's status derivation, the input spinner) can
 * make the same synchronous cache checks the hook makes, without duplicating
 * the key/filters encoding.
 */
export function catalogSearchQueryKey(
  query: string,
  sort: SkillSort,
  filters: SkillFilters,
  searchDescriptions: boolean,
) {
  // In browse mode (empty query) searchDescriptions can't change results —
  // there's no query to match names-vs-descriptions against — so collapse it to
  // false. Otherwise toggling the scope mid-browse would refetch an identical
  // set and dim the rows for nothing.
  const scope = query === "" ? false : searchDescriptions;
  // The filters object goes in the key as-is: React Query hashes plain objects
  // structurally (sorted keys, undefined dropped), so a new SkillFilters field
  // is automatically part of the key — no hand-maintained encoding to forget.
  return ["typesense-catalog", query, sort, filters, scope] as const;
}

interface UseCatalogSearchOptions {
  /**
   * The EFFECTIVE query — already trimmed, debounced, and cache-bypassed by
   * the caller (useDebouncedQueryValue in SkillExplorer). "" = browse.
   */
  query: string;
  sort: SkillSort;
  filters: SkillFilters;
  /** Also match on description (default: names and publishers). */
  searchDescriptions: boolean;
}

/**
 * The active-state catalog query: text search + filters + sort against
 * Typesense (browser-direct), a page at a time (MoreRows in skill-list.tsx).
 *
 * IMPORTANT: useInfiniteQuery's observer reads Date.now() during render, so
 * this hook must only run in components mounted AFTER hydration — i.e. inside
 * the active state, never in the server-rendered entry state (same
 * constraint as PopularList's useHydrated gate in default-skills-list.tsx).
 * The debounce lives with the caller (useDebouncedQueryValue), so the parent can read
 * the same cache entry: see useFoundCount below.
 */
export function useCatalogSearch({
  query: effectiveQuery,
  sort,
  filters,
  searchDescriptions,
}: UseCatalogSearchOptions) {
  const query = useInfiniteQuery({
    queryKey: catalogSearchQueryKey(
      effectiveQuery,
      sort,
      filters,
      searchDescriptions,
    ),
    queryFn: ({ pageParam, signal }) =>
      searchSkills({
        query: effectiveQuery,
        sort,
        filters,
        // Match the key's browse-mode collapse (catalogSearchQueryKey): with
        // no query, query_by is ignored, so the request visibly agrees with the
        // cache key instead of carrying a value that can't affect results.
        searchDescriptions: effectiveQuery ? searchDescriptions : false,
        page: pageParam,
        perPage: PER_PAGE,
        signal,
      }),
    initialPageParam: 1,
    getNextPageParam: (last) =>
      last.page * PER_PAGE < last.found ? last.page + 1 : undefined,
    // Keep the previous result set mounted while a refinement fetches (so
    // typing "auth" → "authe" dims the old rows instead of flashing empty),
    // plus the shared stale/gc policy.
    ...searchResultCache(effectiveQuery),
  });

  const hits: SkillHit[] = useMemo(
    () => (query.data?.pages ?? []).flatMap((p) => p.hits),
    [query.data?.pages],
  );

  const firstPage = query.data?.pages[0];

  return {
    hits,
    pageCount: query.data?.pages.length ?? 0,
    found: firstPage?.found ?? 0,
    /** Page-1 probe verdict — the narrowing filters hid every exact match
     *  for a real word. searchSkills already disowns the engine's fabricated
     *  response (hits and found come back empty), so this is the ONLY
     *  signal in that state; render the filtered-to-empty state from the
     *  verdict's own snapshot fields (see SkillSearchResult.hiddenByFilters). */
    hiddenByFilters: firstPage?.hiddenByFilters,
    /** Showing a PREVIOUS state's rows while this key fetches (searchResultCache)
     *  — drives the loading dim. Deliberately NOT `isFetching`: a background
     *  revalidation of the current key (window refocus after staleTime) must
     *  never dim already-correct rows — the house derived-loading rule. Cold
     *  fetches are covered by `isInitialLoading`, pagination by
     *  `isFetchingNextPage`. (The debounce gap is the caller's to add:
     *  `trimmed !== effectiveQuery`.) */
    isPending: query.isPlaceholderData,
    /** No data at all yet (first ever fetch for this state). */
    isInitialLoading: query.isPending,
    /** Nothing to show: the first page failed. A later page or a background refresh
     *  that fails leaves the results up. */
    failed: query.isLoadingError,
    refetch: query.refetch,
    fetchNextPage: query.fetchNextPage,
    hasNextPage: query.hasNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
    isFetchNextPageError: query.isFetchNextPageError,
  };
}

/**
 * How many skills the current search found, for what sits outside the list. It reads the
 * list's own cache entry, so nothing is asked for twice. Null until there's an answer.
 */
export function useFoundCount(
  key: ReturnType<typeof catalogSearchQueryKey>,
  isActive: boolean,
): number | null {
  const queryClient = useQueryClient();
  // The microtask matters: React Query adds entries while other components render, and
  // telling React about it then is an error.
  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      queryClient.getQueryCache().subscribe((event) => {
        if (event.query.queryKey[0] === "typesense-catalog")
          queueMicrotask(onStoreChange);
      }),
    [queryClient],
  );
  return useSyncExternalStore(
    subscribe,
    () =>
      isActive
        ? (queryClient.getQueryData<InfiniteData<SkillSearchResult>>(key)
            ?.pages[0]?.found ?? null)
        : null,
    () => null,
  );
}

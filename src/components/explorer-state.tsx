import { createContext, use, useCallback, useMemo } from "react";
import { useQueryStates } from "nuqs";
import {
  homeParamParsers,
  homeParamUrlKeys,
  type HomeParams,
  type CatalogSortValue,
} from "@/lib/search-params";
import { type FacetScope, type SkillFilters } from "@/lib/search/typesense";

type SetParams = (
  partial: Partial<HomeParams>,
  options?: { history: "push" | "replace" },
) => void;

/**
 * The home explorer's shared state: the URL params plus the derivations every
 * surface (composer, chin controls, mobile sheet, list region) needs. One
 * context instead of a 20-prop hand-off — consumers read exactly what they
 * use via `useExplorerState()`.
 */
export interface ExplorerState extends HomeParams {
  /** Atomic partial update — multi-param writes are ONE URL/history entry. */
  setParams: SetParams;

  // -- Derived --
  /** textQuery, trimmed. */
  trimmedQuery: string;
  hasQuery: boolean;
  isRepo: boolean;
  /** Any explicit narrowing/sort beyond the entry state (activates search). */
  anyFilter: boolean;
  /**
   * Any actual narrowing filter (Official included) — excludes explicit sort,
   * which activates search but doesn't narrow results. Drives "loosen a
   * filter"-style copy; use `anyFilter` for activation.
   */
  hasNarrowing: boolean;
  /** Text mode with a query, filter, or explicit sort — Typesense drives. */
  searchActive: boolean;
  /** sortParam with null auto-resolved (see autoSort). */
  effectiveSort: CatalogSortValue;
  /** The engine-agnostic filter set for searchSkills/query keys. */
  filters: SkillFilters;
  /** How many filters are on, as the row shows them: Security and Installs each hold
   *  two settings and count once. */
  filterCount: number;

  // -- Actions --
  /** Back to the bare home page: the query, the repo, every filter and the sort. */
  clearAll: () => void;
  /** Every filter off. The sort and what's searched stay: they hide nothing. */
  clearFilters: () => void;
  /**
   * Set the sort, clearing the param when it matches what the UI would
   * auto-resolve to anyway — the URL only carries explicit deviations, and
   * "sort: installs with nothing else" stays the entry state instead of
   * needlessly activating Typesense.
   */
  changeSort: (next: CatalogSortValue) => void;
}

const ExplorerStateContext = createContext<ExplorerState | null>(null);

/**
 * The default sort: installs, since without descriptions a hit always has the
 * query in its name or publisher. Relevance for description search, which
 * matches passing mentions.
 */
function autoSort(hasQuery: boolean, searchDescriptions: boolean) {
  return hasQuery && searchDescriptions ? "relevance" : "installs";
}

function buildExplorerState(
  params: HomeParams,
  setParams: SetParams,
): ExplorerState {
  const trimmedQuery = params.textQuery.trim();
  const hasQuery = trimmedQuery.length > 0;
  const autoDefault = autoSort(hasQuery, params.searchDescriptions);
  const hasNarrowing =
    params.official ||
    params.category.length > 0 ||
    params.publisher.length > 0 ||
    params.audit !== null ||
    params.minInstalls !== null ||
    params.maxInstalls !== null ||
    params.broken ||
    params.hideGitHubOnly;
  const anyFilter = hasNarrowing || params.sortParam !== null;
  const isRepo = params.mode === "repo";

  return {
    ...params,
    setParams,
    trimmedQuery,
    hasQuery,
    isRepo,
    anyFilter,
    hasNarrowing,
    searchActive: !isRepo && (hasQuery || anyFilter),
    effectiveSort: params.sortParam ?? autoDefault,
    filters: {
      officialOnly: params.official || undefined,
      categories: params.category.length > 0 ? params.category : undefined,
      owners: params.publisher.length > 0 ? params.publisher : undefined,
      audit: params.audit ?? undefined,
      minInstalls: params.minInstalls ?? undefined,
      maxInstalls: params.maxInstalls ?? undefined,
      // Always hide skills.sh-flagged forks/copies (parity with the cached
      // Popular query's `!isDuplicate`). No user toggle: the flag is unset
      // across the whole catalog today, so a control would do nothing — see
      // docs/search-overhaul.md. Kept so it auto-applies if it ever populates.
      hideForks: true,
      excludeBroken: params.broken || undefined,
      hideGitHubOnly: params.hideGitHubOnly || undefined,
    },
    filterCount: [
      params.category.length > 0,
      params.publisher.length > 0,
      params.audit !== null || params.hideGitHubOnly,
      params.minInstalls !== null ||
        params.maxInstalls !== null ||
        params.broken,
      params.official,
    ].filter(Boolean).length,
    clearAll: () =>
      setParams({
        mode: "text",
        textQuery: "",
        repoUrl: "",
        sortParam: null,
        searchDescriptions: false,
        category: [],
        publisher: [],
        audit: null,
        minInstalls: null,
        maxInstalls: null,
        broken: false,
        official: false,
        hideGitHubOnly: false,
      }),
    // Doubles as the filtered-to-empty state's "Show all N matches" action
    // (catalog-results.tsx): resets every engine-level narrowing filter this
    // surface can set, so what it reveals matches what the baseline probe
    // counted. Keep in sync with activeNarrowingKeys in src/lib/search/typesense.ts
    // (`source` is in that list but has no home-page control, so it's not
    // resettable — or settable — here).
    clearFilters: () =>
      setParams({
        category: [],
        publisher: [],
        audit: null,
        minInstalls: null,
        maxInstalls: null,
        broken: false,
        official: false,
        hideGitHubOnly: false,
      }),
    changeSort: (next) => {
      setParams({ sortParam: next === autoDefault ? null : next });
    },
  };
}

/** The explorer's state, read from and written to the URL's search params
 *  through nuqs. */
export function ExplorerStateProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [params, setQueryStates] = useQueryStates(homeParamParsers, {
    urlKeys: homeParamUrlKeys,
  });
  const setParams = useCallback<SetParams>(
    (partial, options) => {
      void setQueryStates(partial, options);
    },
    [setQueryStates],
  );
  const value = useMemo(
    () => buildExplorerState(params, setParams),
    [params, setParams],
  );
  return <ExplorerStateContext value={value}>{children}</ExplorerStateContext>;
}

export function useExplorerState(): ExplorerState {
  const ctx = use(ExplorerStateContext);
  if (!ctx) {
    throw new Error(
      "useExplorerState must be used inside ExplorerStateProvider",
    );
  }
  return ctx;
}

/** What each filter's own setting is, so its counts can leave it out. */
const OWN_FILTERS = {
  owners: { owners: undefined },
  categories: { categories: undefined },
  installs: { minInstalls: undefined, maxInstalls: undefined },
} as const satisfies Record<string, Partial<SkillFilters>>;

/** The current search as what a filter's counts cover: without the filter itself, or it
 *  would only ever count what it already lets through. */
export function useFacetScope(own: keyof typeof OWN_FILTERS): FacetScope {
  const { trimmedQuery, searchDescriptions, filters } = useExplorerState();
  return useMemo(
    () => ({
      query: trimmedQuery,
      // Can't change what an empty query matches; keeps the cache key stable
      // (same as catalogSearchQueryKey).
      searchDescriptions: trimmedQuery ? searchDescriptions : false,
      filters: { ...filters, ...OWN_FILTERS[own] },
    }),
    [own, trimmedQuery, searchDescriptions, filters],
  );
}

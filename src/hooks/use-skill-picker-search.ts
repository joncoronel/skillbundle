import { useQuery } from "@tanstack/react-query";
import { searchSkills, type SkillSearchResult } from "@/lib/search/typesense";
import {
  deriveInputLoading,
  useDebouncedQueryValue,
  searchResultCache,
} from "@/hooks/use-debounced-query-value";

// The pickers show a flat, non-paginated list — one page, capped here. Deep
// results past this are reachable by typing a tighter query.
const PICKER_RESULTS = 50;

const NOTHING: SkillSearchResult = { hits: [], found: 0, page: 1 };

/**
 * Query options for the picker's skill search.
 *
 * Name and publisher relevance search with forks/copies hidden. Delisted
 * skills never enter the Typesense index.
 */
function skillPickerSearchOptions(query: string) {
  return {
    queryKey: ["skill-picker-search", query] as const,
    queryFn: ({
      signal,
    }: {
      signal: AbortSignal;
    }): Promise<SkillSearchResult> =>
      searchSkills({
        query,
        filters: { hideForks: true },
        perPage: PICKER_RESULTS,
        signal,
      }),
    initialData: query === "" ? NOTHING : undefined,
    ...searchResultCache(query),
  };
}

/**
 * Debounced Typesense search for the compare picker.
 * The debounce + cache-bypass machinery is the shared
 * `useDebouncedQueryValue` primitive; this hook adds the picker's query
 * wiring and the derived spinner state (`isInputLoading` synchronously covers
 * the debounce → fetch gap so the input icon doesn't flash back to the search
 * glyph mid-typing).
 */
export function useSkillPickerSearch(rawQuery: string) {
  const trimmed = rawQuery.trim();
  const effectiveQuery = useDebouncedQueryValue(
    rawQuery,
    (t) => skillPickerSearchOptions(t).queryKey,
  );

  const search = useQuery({
    ...skillPickerSearchOptions(effectiveQuery),
    enabled: effectiveQuery.length > 0,
  });

  return {
    effectiveQuery,
    search,
    isInputLoading: deriveInputLoading(trimmed, effectiveQuery, search),
  };
}

import { Activity, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { UserIcon } from "@hugeicons/core-free-icons";
import type { PopularPage } from "@/lib/catalog-types";
import Link from "@/components/link";
import { useExplorerState } from "@/components/explorer-state";
import { SearchFilters, SearchOptions } from "@/components/search-filters";
import { RepoMatches } from "@/components/repo-matches";
import { PAGE_WIDTH } from "@/components/page";
import { SearchBox } from "@/components/search-box";
import { EmptyList, MoreRows, SkillList } from "@/components/skill-list";
import { SkillRowsSkeleton, type Board } from "@/components/skill-row";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  catalogSearchQueryKey,
  useCatalogSearch,
  useFoundCount,
} from "@/hooks/use-catalog-search";
import {
  searchResultCache,
  useDebouncedQueryValue,
} from "@/hooks/use-debounced-query-value";
import { useHydrated } from "@/hooks/use-hydrated";
import { useInfiniteScrollSentinel } from "@/hooks/use-infinite-scroll-sentinel";
import { useForgetScene, useHomeScene, useSetHeroGone } from "@/lib/home-scene";
import { hotQuery, trendingQuery } from "@/lib/live-queries";
import { searchPublishers } from "@/lib/search/typesense";
import { categoryHref, ownerHref } from "@/lib/skill-urls";
import { cn, plural } from "@/lib/utils";
import { fetchPopular } from "@/server/live";
import { CATEGORY_LABELS, type CategoryKey } from "@shared/categories";

/** The home page: a big search box over the catalog, or the results of using it. */
export function HomePage({ popular }: { popular: PopularPage }) {
  useForgetScene();
  const { inResults } = useHomeScene();
  const { isRepo } = useExplorerState();
  return (
    <div className={PAGE_WIDTH}>
      {!inResults ? (
        <Hero popular={popular} />
      ) : isRepo ? (
        <RepoMatches />
      ) : (
        <Results popular={popular} />
      )}
    </div>
  );
}

// ── Before searching ───────────────────────────────────────────────────────

const HERO_CATEGORIES: CategoryKey[] = [
  "frontend",
  "design",
  "testing",
  "security",
  "docs",
];

function Hero({ popular }: { popular: PopularPage }) {
  const box = useRef<HTMLDivElement>(null);
  const setHeroGone = useSetHeroGone();
  useEffect(() => {
    // Gone once it's under the header.
    const seen = new IntersectionObserver(
      ([entry]) => setHeroGone(!entry.isIntersecting),
      { rootMargin: "-76px 0px 0px 0px" },
    );
    seen.observe(box.current!);
    return () => {
      seen.disconnect();
      setHeroGone(false);
    };
  }, [setHeroGone]);

  return (
    <>
      <section className="mx-auto max-w-[48rem] pt-[clamp(1.5rem,8vh,5.5rem)]">
        <h1 className="text-center text-hero">
          Take a peep before you install it.
        </h1>
        <p className="mx-auto mt-4 max-w-[46ch] text-center text-base text-muted-foreground sm:text-lg">
          Agent skills from skills.sh and GitHub, with their security audits,
          installs and what changed.
        </p>
        <div ref={box}>
          <SearchBox size="hero" className="mt-1" />
        </div>
        <ul className="mt-5 flex flex-wrap justify-center gap-2">
          {HERO_CATEGORIES.map((key) => (
            <li key={key}>
              <Link
                href={categoryHref(key)}
                className="block rounded-full bg-foreground/5 px-4 py-2 text-sm font-medium transition-[background-color,scale] duration-150 hover:bg-foreground/9 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-97"
              >
                <span data-title={categoryHref(key)} className="block">
                  {CATEGORY_LABELS[key]}
                </span>
              </Link>
            </li>
          ))}
          <li>
            <Link
              href="/skills"
              className="block rounded-full px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              All categories
            </Link>
          </li>
        </ul>
      </section>
      <Catalog popular={popular} />
    </>
  );
}

const BOARDS = [
  { view: null, label: "Popular", note: "Most installed of all time" },
  { view: "trending", label: "Trending", note: "Most installed today" },
  { view: "hot", label: "Hot", note: "Most installed this hour" },
] as const;

/** Popular, Trending and Hot, under the box. */
function Catalog({ popular }: { popular: PopularPage }) {
  const { view, setParams } = useExplorerState();
  const current = BOARDS.find((b) => b.view === view) ?? BOARDS[0];
  return (
    <section
      aria-label="Skills"
      className="mt-[clamp(3rem,8vh,5rem)]"
      aria-live="off"
    >
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-2 sm:px-3">
        <div
          role="group"
          aria-label="Which skills"
          className="flex gap-5 text-title"
        >
          {BOARDS.map((b) => (
            <button
              key={b.label}
              type="button"
              aria-pressed={b === current}
              onClick={() => setParams({ view: b.view })}
              className="cursor-pointer rounded-lg text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring aria-pressed:text-foreground"
            >
              {b.label}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">{current.note}</p>
      </div>
      {/* Kept, so coming back to Popular is where it was left. */}
      <Activity mode={current.view === null ? "visible" : "hidden"}>
        <PopularList popular={popular} />
      </Activity>
      {current.view && <BoardList key={current.view} board={current.view} />}
    </section>
  );
}

function BoardList({ board }: { board: Board }) {
  const { data, isPending, isLoadingError, refetch } = useQuery(
    board === "hot" ? hotQuery() : trendingQuery(),
  );
  if (isPending) return <SkillRowsSkeleton />;
  if (isLoadingError)
    return (
      <EmptyList title="This list didn’t load">
        <Button variant="secondary" onClick={() => void refetch()}>
          Try again
        </Button>
      </EmptyList>
    );
  if (!data?.length)
    return (
      <EmptyList title="Nothing here right now">
        The list is refreshed every hour.
      </EmptyList>
    );
  return <SkillList skills={data} board={board} />;
}

/** The observer behind it reads the clock, which can't be in cached HTML. So the first
 *  30 rows are plain until the browser has taken over. */
function PopularList({ popular }: { popular: PopularPage }) {
  return useHydrated() ? (
    <PopularPages popular={popular} />
  ) : (
    <SkillList skills={popular.page} />
  );
}

function PopularPages({ popular }: { popular: PopularPage }) {
  const query = useInfiniteQuery({
    queryKey: ["skills", "popular"],
    // Only asked for later pages: the first came with the page.
    queryFn: ({ pageParam }) => fetchPopular({ data: pageParam ?? "" }),
    initialPageParam: null as string | null,
    initialData: { pages: [popular], pageParams: [null] },
    getNextPageParam: (last) => (last.isDone ? undefined : last.continueCursor),
    staleTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const skills = useMemo(
    () => query.data.pages.flatMap((p) => p.page),
    [query.data.pages],
  );
  const sentinelRef = useInfiniteScrollSentinel({
    hasNextPage: query.hasNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
    hasFailed: query.isFetchNextPageError,
    fetchNextPage: query.fetchNextPage,
  });
  return (
    <SkillList
      skills={skills}
      footer={
        <MoreRows
          sentinelRef={sentinelRef}
          isLoading={query.isFetchingNextPage}
          hasFailed={query.isFetchNextPageError}
          onRetry={() => void query.fetchNextPage()}
        />
      }
    />
  );
}

// ── Results ────────────────────────────────────────────────────────────────

/** Search results as they're typed for, or the whole catalog until there's a search. */
function Results({ popular }: { popular: PopularPage }) {
  const {
    textQuery,
    trimmedQuery,
    anyFilter,
    searchActive,
    effectiveSort,
    filters,
    searchDescriptions,
  } = useExplorerState();
  // What is actually asked for: a moment behind the typing.
  const query = useDebouncedQueryValue(textQuery, (text) =>
    catalogSearchQueryKey(text, effectiveSort, filters, searchDescriptions),
  );
  // Until there is a real search, "" would fetch the whole catalog. With filters on, ""
  // is a search of its own, but not while there's text on its way.
  const isAsking =
    searchActive && (query !== "" || (anyFilter && trimmedQuery === ""));
  const isHydrated = useHydrated();
  const isWaiting = searchActive && !(isAsking && isHydrated);
  const found = useFoundCount(
    catalogSearchQueryKey(query, effectiveSort, filters, searchDescriptions),
    isAsking,
  );

  return (
    <>
      <h1 className="sr-only">Search results</h1>
      <div className="pt-3 sm:pt-6">
        <div data-scene="filters">
          <SearchFilters found={found} />
        </div>
        <div className="mt-4">
          {!searchActive ? (
            <PopularList popular={popular} />
          ) : isWaiting ? (
            <ResultsShell title={null}>
              <SkillRowsSkeleton />
            </ResultsShell>
          ) : (
            <Hits query={query} isBehind={trimmedQuery !== query} />
          )}
        </div>
      </div>
    </>
  );
}

/** The line over the results, with how many there are. Publishers who match go on it too,
 *  so nothing moves when they come. */
function ResultsShell({
  title,
  query = "",
  children,
}: {
  title: string | null;
  query?: string;
  children: ReactNode;
}) {
  return (
    <>
      <div className="mb-3 flex min-h-8 items-center gap-x-5 px-3 text-sm">
        <p
          role="status"
          className="shrink-0 text-muted-foreground tabular-nums empty:hidden"
        >
          {title}
        </p>
        <PublisherMatches query={query} />
        <SearchOptions />
      </div>
      {children}
    </>
  );
}

/** The publishers a search is likely about, each a way to all of their skills. */
function PublisherMatches({ query }: { query: string }) {
  const { data } = useQuery({
    queryKey: ["publisher-search", query],
    queryFn: ({ signal }) => searchPublishers(query, signal),
    enabled: query !== "",
    ...searchResultCache(query),
  });
  if (!data?.length) return null;
  return (
    <nav
      aria-label="Publishers"
      className="-my-1 flex min-w-0 [scrollbar-width:none] items-center gap-5 overflow-x-auto py-1 transition-opacity duration-200 motion-reduce:transition-none starting:opacity-0"
    >
      {data.map((p) => (
        <Link
          key={p.owner}
          href={ownerHref(p.owner)}
          // A way to somewhere else, so it doesn't look like the filters over it.
          className="group flex h-8 shrink-0 items-center gap-1.5 rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <HugeiconsIcon
            icon={UserIcon}
            strokeWidth={2.2}
            className="size-3.5"
          />
          <span
            data-title={ownerHref(p.owner)}
            className="font-semibold underline-offset-3 group-hover:underline"
          >
            {p.owner}
          </span>
          <span className="text-muted-foreground tabular-nums">
            {plural(p.skillCount, "skill")}
          </span>
        </Link>
      ))}
    </nav>
  );
}

function Hits({ query, isBehind }: { query: string; isBehind: boolean }) {
  const {
    effectiveSort,
    filters,
    searchDescriptions,
    hasNarrowing,
    setParams,
    clearFilters,
  } = useExplorerState();
  const search = useCatalogSearch({
    query,
    sort: effectiveSort,
    filters,
    searchDescriptions,
  });
  const sentinelRef = useInfiniteScrollSentinel({
    hasNextPage: search.hasNextPage,
    isFetchingNextPage: search.isFetchingNextPage,
    hasFailed: search.isFetchNextPageError,
    fetchNextPage: search.fetchNextPage,
  });

  if (search.failed)
    return (
      <EmptyList title="Search isn’t answering">
        <Button variant="secondary" onClick={() => void search.refetch()}>
          Try again
        </Button>
      </EmptyList>
    );
  if (search.isInitialLoading)
    return (
      <ResultsShell title={null} query={query}>
        <SkillRowsSkeleton />
      </ResultsShell>
    );

  // Everything said about hidden matches comes from the answer itself: the filters may
  // already have moved on (src/lib/search/typesense.ts).
  const hidden = search.hiddenByFilters;
  return (
    <div
      className={cn(
        "transition-opacity duration-200 motion-reduce:transition-none",
        (isBehind || search.isPending) && "opacity-55",
      )}
    >
      {hidden ? (
        <EmptyList
          title={
            hidden.officialOnly
              ? `No official skill matches “${hidden.query}”`
              : `Nothing matches “${hidden.query}” with these filters`
          }
        >
          <Button variant="secondary" onClick={clearFilters}>
            {hidden.count === 1
              ? "Show the one it hides"
              : `Show the ${hidden.count.toLocaleString("en-US")} they hide`}
          </Button>
        </EmptyList>
      ) : search.hits.length === 0 ? (
        <ResultsShell title={null} query={query}>
          <EmptyList
            title={query ? `No skill called “${query}”` : "No skill fits those"}
          >
            {query && !searchDescriptions ? (
              <>
                <p>
                  This looked at names and publishers. The word could still be
                  in a description.
                </p>
                <Button
                  variant="secondary"
                  onClick={() => setParams({ searchDescriptions: true })}
                >
                  Search descriptions too
                </Button>
              </>
            ) : hasNarrowing ? (
              <Button variant="secondary" onClick={clearFilters}>
                Clear the filters
              </Button>
            ) : (
              <p>Try a shorter word, or the name of a tool you use.</p>
            )}
            {query && (
              <p>
                Looking for one you made?{" "}
                <Link
                  href="/add"
                  className="font-medium text-foreground underline underline-offset-3"
                >
                  Add it
                </Link>
              </p>
            )}
          </EmptyList>
        </ResultsShell>
      ) : (
        <ResultsShell
          title={`${search.found.toLocaleString("en-US")} ${search.found === 1 ? "skill" : "skills"}`}
          query={query}
        >
          <SkillList
            skills={search.hits}
            footer={
              <MoreRows
                sentinelRef={sentinelRef}
                isLoading={search.isFetchingNextPage}
                hasFailed={search.isFetchNextPageError}
                onRetry={() => void search.fetchNextPage()}
              />
            }
          />
        </ResultsShell>
      )}
    </div>
  );
}

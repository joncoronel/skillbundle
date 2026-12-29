/**
 * Browser-direct Typesense search client.
 *
 * Reads the VITE_TYPESENSE_* vars and queries the search endpoint with a
 * search-only key, so search traffic (queries + results) goes browser → Railway
 * → browser and never touches the Worker. See docs/search-overhaul.md.
 *
 * The search key is search-only (documents:search); exposing it client-side is
 * expected and safe. This module is transport + query building only — the app's
 * filter/sort UI composes SkillSearchArgs; the mapping to Typesense params lives
 * here so the rest of the app stays engine-agnostic.
 */

import type { TypesenseSkillDoc } from "@shared/typesense";
import {
  likelyPublishers,
  ownerPart,
  type PublisherHit,
} from "@/lib/search/publishers";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const HOST = import.meta.env.VITE_TYPESENSE_HOST;
const SEARCH_KEY = import.meta.env.VITE_TYPESENSE_SEARCH_KEY;
// The "skills" default only applies in production builds. Dev must set
// VITE_TYPESENSE_COLLECTION explicitly (e.g. "skills_dev") — a silent
// fallback here would point a misconfigured dev browser at the prod index.
// Every `vite build` (staging included) runs NODE_ENV=production and so
// inherits the prod default unless its env file sets one — deliberate: a
// deployed non-production build should search the real (public, read-only)
// catalog rather than an empty index. `skills_dev` is a
// leftover copy that nothing updates any more.
const COLLECTION =
  import.meta.env.VITE_TYPESENSE_COLLECTION ??
  (process.env.NODE_ENV === "production" ? "skills" : undefined);

/**
 * Is the engine configured at all?
 *
 * Exists for the two server-side loaders behind `/skills`
 * (src/lib/category-skills.ts, src/lib/category-counts.ts). Every other caller is a
 * search box in the browser, where `requireConfig`'s throw is the right
 * answer; for the loaders it is not, because CI runs the app without these
 * secrets and the category pages should render empty there. See
 * `src/lib/category-skills.ts`.
 */
export function isTypesenseConfigured(): boolean {
  return Boolean(HOST && SEARCH_KEY && COLLECTION);
}

function requireConfig(): {
  host: string;
  searchKey: string;
  collection: string;
} {
  if (!HOST || !SEARCH_KEY || !COLLECTION) {
    throw new Error(
      "Typesense is not configured (VITE_TYPESENSE_HOST / _SEARCH_KEY " +
        "/ _COLLECTION — the collection default applies only in production).",
    );
  }
  return { host: HOST, searchKey: SEARCH_KEY, collection: COLLECTION };
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * A search hit: the document the jobs Worker sends (the same type, so this can't
 * drift from what's indexed) minus its time stamp, plus the search-time highlight.
 */
export interface SkillHit extends Omit<TypesenseSkillDoc, "syncedAt"> {
  /**
   * Typesense's highlight of `name`: the field value with matched tokens wrapped
   * in `<mark>…</mark>`. Present only on query searches (not browse). It's
   * fuzzy-aware — a typo'd query still marks the corrected token — so we render
   * this rather than re-marking the query client-side. Parse via
   * `renderHighlight` (never innerHTML). Undefined = show the plain name.
   */
  nameHighlight?: string;
}

export interface FacetCount {
  value: string;
  count: number;
}

export interface SkillSearchResult {
  found: number;
  page: number;
  hits: SkillHit[];
  /**
   * Set when the literal query has exact matches in the catalog (baseline
   * filters only) but the active narrowing filters exclude EVERY one of
   * them. In that state the engine's whole response is typo-corrected
   * fallback: Typesense decides "no exact results, escalate to typos" AFTER
   * filter_by, so a real word whose matches are all filtered out gets
   * silently swapped for its edit-distance neighbors (query "hero" +
   * Official → "zero" skills). A set verdict therefore comes with `hits`,
   * and `found` EMPTY — the fabricated response is disowned at the
   * source, so a consumer that ignores this field degrades to an honest
   * generic empty state instead of re-shipping the fabricated results.
   * Render a filtered-to-empty state from the verdict's own fields (see
   * HiddenByFilters on why not from live UI state).
   *
   * A genuinely typo'd query ("naxt") never sets this — it has no exact
   * matches for filters to hide — so typo correction keeps working under
   * filters. Probed only on page 1 of a query search with narrowing filters;
   * undefined everywhere else (including probe transport failures, where we
   * fall back to trusting the engine's results).
   */
  hiddenByFilters?: HiddenByFilters;
}

/**
 * The filtered-to-empty verdict (see SkillSearchResult.hiddenByFilters). It
 * snapshots the state it was computed FOR: while the old rows are held a previous
 * key's verdict renders (dimmed) while the live query/filter props are
 * already ahead of it, so empty-state copy built from live state would
 * describe a state this verdict knows nothing about. Build the copy from
 * these fields only.
 */
export interface HiddenByFilters {
  /** Exact matches for the literal query under baseline filters alone — what
   *  clearing the narrowing filters reveals. */
  count: number;
  /** The query the verdict was computed for. */
  query: string;
  /** Official was the sole active narrowing filter — picks the copy that
   *  names it (the common toggle case). */
  officialOnly: boolean;
}

/**
 * Catalog sorts. All map to per-skill fields so they compose with any query.
 * "recent" (contentUpdatedAt) and "rising" (momentum7d) join once the sync
 * populates those fields — adding them earlier would sort on data no document
 * has yet.
 */
export type SkillSort = "relevance" | "installs";

export interface SkillFilters {
  /** Only curated/official skills. */
  officialOnly?: boolean;
  /**
   * Audit narrowing: "pass" = passed audits only; "nofail" = anything except
   * a failed verdict (pass/warn/unknown all allowed).
   */
  audit?: "pass" | "nofail";
  /** Hide forks/copies (defaults handled by the caller). */
  hideForks?: boolean;
  /** Drop skills whose SKILL.md fetch failed (install command may break). */
  excludeBroken?: boolean;
  /** Lifetime installs, at least this many. */
  minInstalls?: number;
  /** And fewer than this many. */
  maxInstalls?: number;
  /** Restrict to one publisher ("owner/repo" or "owner"). Exact match. */
  source?: string;
  /** Restrict to any of these publisher owners (slug before "/" in source). */
  owners?: string[];
  /** Any of these category keys. */
  categories?: string[];
  /**
   * Hide GitHub-only skills (show only skills.sh-backed ones). Backed by the
   * faceted isGitHubOnly doc field. Boolean on purpose — it mirrors the URL
   * param and the sibling hide-toggles; widen to a tri-state only if a
   * GitHub-only-only browse surface ever exists.
   */
  hideGitHubOnly?: boolean;
}

export interface SkillSearchArgs {
  /** Text query; "" (or omitted) = browse the whole catalog. */
  query?: string;
  sort?: SkillSort;
  filters?: SkillFilters;
  /** Also match on `description` (default: names and publishers). */
  searchDescriptions?: boolean;
  page?: number;
  perPage?: number;
  /** Cancels a stale in-flight request (React Query passes its queryFn signal
   *  through here, so superseded keystrokes abort instead of racing). */
  signal?: AbortSignal;
}

// ---------------------------------------------------------------------------
// Query building
// ---------------------------------------------------------------------------

// Field-name accessor tied to the indexed doc shape: a doc-field rename becomes
// a compile error at every filter/facet site instead of a silently-broken query
// string — the client-side counterpart to the type check in shared/typesense.ts.
const field = (name: keyof TypesenseSkillDoc): string => name;

function buildFilterBy(filters: SkillFilters = {}): string | undefined {
  const clauses: string[] = [];
  if (filters.officialOnly) clauses.push(`${field("isOfficial")}:true`);
  if (filters.audit === "pass")
    clauses.push(`${field("worstAuditStatus")}:=pass`);
  if (filters.audit === "nofail")
    clauses.push(`${field("worstAuditStatus")}:!=fail`);
  if (filters.hideForks) clauses.push(`${field("isDuplicate")}:false`);
  // Typesense SKIPS docs missing a filtered field, so this clause only
  // behaves once the collection schema carries isGitHubOnly and docs are
  // synced (see the deploy note on skillsCollectionSchema in
  // shared/typesense.ts). Default off adds no clause, so the baseline
  // view never depends on it.
  if (filters.hideGitHubOnly) clauses.push(`${field("isGitHubOnly")}:false`);
  if (filters.excludeBroken)
    clauses.push(`${field("hasContentFetchError")}:false`);
  if (filters.minInstalls !== undefined)
    clauses.push(`${field("installs")}:>=${filters.minInstalls}`);
  if (filters.maxInstalls !== undefined)
    clauses.push(`${field("installs")}:<${filters.maxInstalls}`);
  // Backtick-quote string values. These come from the URL (?pub=, source), so
  // strip any backtick first: an unescaped one closes the quote early and
  // malforms the filter, which Typesense 400s — turning "0 results" into the
  // full "Search is unavailable" error card. Owners/sources are slugs, so a
  // backtick is never a legitimate character to drop.
  const quote = (v: string) => `\`${v.replace(/`/g, "")}\``;
  if (filters.source)
    clauses.push(`${field("source")}:=${quote(filters.source)}`);
  if (filters.owners && filters.owners.length > 0) {
    // Any-of: owner:=[`a`,`b`].
    clauses.push(`${field("owner")}:=[${filters.owners.map(quote).join(",")}]`);
  }
  if (filters.categories && filters.categories.length > 0) {
    clauses.push(
      `${field("tags")}:=[${filters.categories.map(quote).join(",")}]`,
    );
  }
  return clauses.length > 0 ? clauses.join(" && ") : undefined;
}

/**
 * Which filters narrow beyond the catalog baseline — THE enumeration of the
 * narrowing set; everything else derives from it (probe gating and the
 * verdict's officialOnly here, and the explorer's "Show all N matches"
 * action resets the same set — see clearSheetFilters in explorer-state.tsx).
 * `hideForks` is NOT narrowing: it's the always-on default every catalog
 * surface applies (and matches the entire catalog today — see
 * explorer-state.tsx), so it belongs on BOTH sides of the hidden-by-filters
 * comparison rather than triggering probes by itself.
 */
export function activeNarrowingKeys(
  filters: SkillFilters = {},
): (keyof SkillFilters)[] {
  const keys: (keyof SkillFilters)[] = [];
  if (filters.officialOnly) keys.push("officialOnly");
  if (filters.audit) keys.push("audit");
  if (filters.excludeBroken) keys.push("excludeBroken");
  if (filters.minInstalls !== undefined) keys.push("minInstalls");
  if (filters.maxInstalls !== undefined) keys.push("maxInstalls");
  if (filters.source) keys.push("source");
  if (filters.owners !== undefined && filters.owners.length > 0)
    keys.push("owners");
  if (filters.categories !== undefined && filters.categories.length > 0)
    keys.push("categories");
  if (filters.hideGitHubOnly) keys.push("hideGitHubOnly");
  return keys;
}

// Match quality, then installs. Ties are common, so installs decide most of
// the order. An official-first tie-breaker used to sit between the two and put
// 58-install namesakes above shadcn/ui's own skill.
const RELEVANCE_SORT_BY = "_text_match:desc,installs:desc";

/**
 * Map a catalog sort to a Typesense sort_by. `relevance` uses text ranking with
 * a trust tie-breaker when a query is present, but falls back to installs when
 * browsing (relevance is meaningless with no query / a match-all `*`).
 */
function buildSortBy(sort: SkillSort | undefined, hasQuery: boolean): string {
  switch (sort) {
    case "installs":
      return "installs:desc";
    case "relevance":
    case undefined:
      return hasQuery ? RELEVANCE_SORT_BY : "installs:desc";
  }
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

interface RawHighlight {
  field: string;
  value?: string;
}

interface RawHit {
  // The wire document is the synced doc as indexed — syncedAt included,
  // nameHighlight (a search-time construct) never present. SkillHit is
  // built from it explicitly below.
  document: TypesenseSkillDoc;
  // Newer Typesense returns `highlight` (keyed by field); older, `highlights`
  // (an array). We read whichever is present.
  highlight?: Record<string, { value?: string }>;
  highlights?: RawHighlight[];
}

interface RawSearchResponse {
  found: number;
  page: number;
  hits?: RawHit[];
  /** Instead of `hits`, when `group_by` was asked for. */
  grouped_hits?: Array<{ found?: number; hits: RawHit[] }>;
  facet_counts?: Array<{
    field_name: string;
    counts: Array<{ value: string; count: number }>;
  }>;
}

function readHighlight(
  h: RawHit,
  of: "name" | "owner" = "name",
): string | undefined {
  return (
    h.highlight?.[of]?.value ?? h.highlights?.find((x) => x.field === of)?.value
  );
}

/** A hit as rows take it. */
function toSkillHit(h: RawHit): SkillHit {
  // Strip the mark-and-sweep bookkeeping stamp so rows carry only the
  // catalog fields SkillHit declares.
  const { syncedAt, ...doc } = h.document;
  void syncedAt;
  return { ...doc, nameHighlight: readHighlight(h) };
}

/** Search parameters as a plain record — serializable to a GET query string
 *  (tsSearch) or embedded in a multi_search body (tsMultiSearch) unchanged. */
type TsParams = Record<string, string>;

/**
 * Shared transport for the single-search endpoints: one search request against
 * the configured collection with the search-only key, throwing on config or
 * HTTP errors (callers are React Query queryFns — they surface it).
 */
async function tsSearch(
  params: TsParams,
  label: string,
  signal?: AbortSignal,
): Promise<RawSearchResponse> {
  const { host, searchKey, collection } = requireConfig();
  const url =
    `https://${host}/collections/${encodeURIComponent(collection)}` +
    `/documents/search?${new URLSearchParams(params).toString()}`;
  const res = await fetch(url, {
    headers: { "X-TYPESENSE-API-KEY": searchKey },
    signal,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Typesense ${label} ${res.status}: ${body.slice(0, 200)}`);
  }
  return (await res.json()) as RawSearchResponse;
}

/** A failed entry in a multi_search response — Typesense returns HTTP 200 for
 *  the batch and reports per-search failures inline. */
interface RawSearchError {
  code: number;
  error: string;
}

function isSearchError(
  r: RawSearchResponse | RawSearchError,
): r is RawSearchError {
  return "error" in r;
}

/**
 * Batched transport: N searches in ONE request via Typesense's multi_search
 * endpoint (same search-only key). Used when a catalog search carries its
 * honest-fallback probes, so the extra queries cost no extra round trip.
 * Throws on config/HTTP errors — a batch-level failure fails the whole
 * request, exactly as it would on the single-search path (same host, same
 * key; no fallback). Per-search failures come back inline as RawSearchError
 * entries for the caller to triage: a probe that errors individually loses
 * its verdict, not the search it rides with.
 */
async function tsMultiSearch(
  searches: TsParams[],
  label: string,
  signal?: AbortSignal,
): Promise<Array<RawSearchResponse | RawSearchError>> {
  const { host, searchKey, collection } = requireConfig();
  const res = await fetch(`https://${host}/multi_search`, {
    method: "POST",
    headers: {
      "X-TYPESENSE-API-KEY": searchKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      searches: searches.map((s) => ({ collection, ...s })),
    }),
    signal,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Typesense ${label} ${res.status}: ${body.slice(0, 200)}`);
  }
  const body = (await res.json()) as {
    results: Array<RawSearchResponse | RawSearchError>;
  };
  return body.results;
}

// Searched fields in rank order. `owner` matches whole words with no typos:
// with prefix on, "next" matched every nextlevelbuilder skill.
const MATCH_FIELDS = [
  { name: field("name"), weight: 3, prefix: true, typos: 2 },
  { name: field("owner"), weight: 2, prefix: false, typos: 0 },
  { name: field("description"), weight: 1, prefix: true, typos: 2 },
];

/**
 * The text-matching half of a catalog search, shared with the facet counts so
 * a picker's counts match the results list exactly.
 */
function matchParams(query: string, searchDescriptions?: boolean): TsParams {
  const fields = MATCH_FIELDS.filter(
    (f) => searchDescriptions || f.name !== "description",
  );
  const column = (pick: (f: (typeof fields)[number]) => string | number) =>
    fields.map(pick).join(",");
  return {
    q: query || "*", // "*" = match-all for browse
    // How many words a partial last word may complete to. The default (4)
    // is chosen per request, so filtered results and picker counts
    // disagreed; 1000 covers the catalog for ~1-2ms.
    max_candidates: "1000",
    query_by: column((f) => f.name),
    query_by_weights: column((f) => f.weight),
    prefix: column((f) => String(f.prefix)),
    num_typos: column((f) => f.typos),
  };
}

/**
 * Runs `params` with the honest-fallback probes when a query meets narrowing
 * filters. `hiddenCount` is set when the filters hid every exact match: the
 * response is then typo fallback and must not be shown or counted. `match`
 * is the `matchParams` that `params` was built from.
 */
async function searchWithFallbackCheck(
  params: TsParams,
  match: TsParams,
  query: string,
  filters: SkillFilters | undefined,
  label: string,
  signal: AbortSignal | undefined,
  probe: boolean,
): Promise<{ raw: RawSearchResponse; hiddenCount?: number }> {
  if (!probe || !query || activeNarrowingKeys(filters).length === 0) {
    return { raw: await tsSearch(params, label, signal) };
  }
  const probeBase: TsParams = {
    // Mirror the main query's matching scope exactly — the probes answer
    // "would THIS search have exact matches", not some other search's.
    ...match,
    num_typos: "0",
    per_page: "0", // count-only: `found` is all we read
  };

  const narrowedProbe: TsParams = { ...probeBase };
  if (params.filter_by) narrowedProbe.filter_by = params.filter_by;

  // Baseline = the catalog's always-on defaults only (hideForks), so the
  // count matches what clearing the narrowing filters would reveal.
  const baselineFilterBy = buildFilterBy({ hideForks: filters?.hideForks });
  const baselineProbe: TsParams = { ...probeBase };
  if (baselineFilterBy) baselineProbe.filter_by = baselineFilterBy;

  const [main, narrowed, baseline] = await tsMultiSearch(
    [params, narrowedProbe, baselineProbe],
    label,
    signal,
  );
  // Shape guard first: a short/malformed batch must surface as the labeled
  // error below, not as an `in`-operator TypeError inside isSearchError.
  if (main === undefined) {
    throw new Error(`Typesense ${label}: malformed multi_search response`);
  }
  if (isSearchError(main)) {
    throw new Error(`Typesense ${label} ${main.code}: ${main.error}`);
  }
  // Probe failures degrade gracefully: no verdict, trust the main results.
  const hidden =
    narrowed !== undefined &&
    baseline !== undefined &&
    !isSearchError(narrowed) &&
    !isSearchError(baseline) &&
    narrowed.found === 0 &&
    baseline.found > 0;
  return { raw: main, hiddenCount: hidden ? baseline.found : undefined };
}

/**
 * Run a catalog search / browse against Typesense. Throws if the engine isn't
 * configured or the request fails — callers (a React Query queryFn) surface it.
 */
export async function searchSkills(
  args: SkillSearchArgs,
): Promise<SkillSearchResult> {
  const query = args.query?.trim() ?? "";
  const hasQuery = query.length > 0;
  const page = args.page ?? 1;

  const match = matchParams(query, args.searchDescriptions);
  const params: TsParams = { ...match };
  if (hasQuery) {
    // Highlight the full `name` (it's short, so no snippet windowing) so the UI
    // can mark matched tokens — fuzzy-aware, straight from the engine. Browse
    // (`*`) needs no highlight; omitting it there avoids a whole-name mark.
    params.highlight_full_fields = "name";
  }
  params.page = String(page);
  params.per_page = String(args.perPage ?? 30);

  const filterBy = buildFilterBy(args.filters);
  if (filterBy) params.filter_by = filterBy;

  // Always present (every catalog sort maps to a sort_by).
  params.sort_by = buildSortBy(args.sort, hasQuery);

  // Honest-fallback probes (see SkillSearchResult.hiddenByFilters). Typesense
  // escalates to typo matching when the FILTERED exact-match set is empty, so
  // a narrowed query search can't tell "this word doesn't exist" (typo
  // correction welcome) from "this word exists but the filters hid it" (typo
  // correction fabricates a disjoint result set). Two count-only exact twins
  // of the main query — one narrowed, one baseline — make that call, batched
  // into the SAME request via multi_search so they cost no extra round trip.
  // Page 1 only: the verdict can't change with the page.
  const narrowingKeys = activeNarrowingKeys(args.filters);
  const { raw, hiddenCount } = await searchWithFallbackCheck(
    params,
    match,
    query,
    args.filters,
    "search",
    args.signal,
    page === 1,
  );
  const hiddenByFilters: HiddenByFilters | undefined =
    hiddenCount === undefined
      ? undefined
      : {
          count: hiddenCount,
          // Snapshot the state the verdict was computed FOR — the empty state
          // renders these even when it's a previous key's data showing dimmed
          // while the old rows are held (see HiddenByFilters).
          query,
          officialOnly:
            narrowingKeys.length === 1 && narrowingKeys[0] === "officialOnly",
        };

  // A set verdict DISOWNS the engine's response: the hits are typo fallback
  // for a word the filters hid (never render them), and a real `found` would
  // keep pagination alive for rows no one shows. Returning them empty makes
  // naive consumption fail honest.
  if (hiddenByFilters) {
    return { found: 0, page: raw.page, hits: [], hiddenByFilters };
  }

  return {
    found: raw.found,
    page: raw.page,
    hits: (raw.hits ?? []).map(toSkillHit),
  };
}

// ---------------------------------------------------------------------------
// Publishers
// ---------------------------------------------------------------------------

/**
 * Publishers have no documents of their own, so this groups skills by who made them: one
 * group each, led by their most installed skill. Unlike a skill search, which wants whole
 * owner names, a few letters or a misspelling will do.
 */
const publisherParams = (text: string): TsParams => ({
  q: ownerPart(text),
  query_by: field("owner"),
  prefix: "true",
  num_typos: "1",
  max_candidates: "1000",
  group_by: field("owner"),
  group_limit: "1",
  per_page: "10",
  sort_by: "installs:desc",
  filter_by: buildFilterBy({ hideForks: true })!,
  highlight_full_fields: "owner",
});

const toPublishers = (text: string, raw: RawSearchResponse) =>
  likelyPublishers(
    text,
    (raw.grouped_hits ?? []).flatMap(
      ({ found, hits: [top] }): PublisherHit[] =>
        top?.document.owner
          ? [
              {
                owner: top.document.owner,
                highlight: readHighlight(top, "owner"),
                skillCount: found ?? 1,
                topInstalls: top.document.installs,
                isOfficial: Boolean(top.document.curatedOwner),
              },
            ]
          : [],
    ),
  );

export async function searchPublishers(
  text: string,
  signal?: AbortSignal,
): Promise<PublisherHit[]> {
  if (!ownerPart(text)) return [];
  const raw = await tsSearch(publisherParams(text), "publishers", signal);
  return toPublishers(text, raw);
}

/** What the list under the search box offers. One request, so both parts come together.
 *  Without the publishers it's still a list; without the skills it's an error. */
export async function searchSuggestions(
  text: string,
  signal?: AbortSignal,
): Promise<{ hits: SkillHit[]; publishers: PublisherHit[] }> {
  const [skills, publishers] = await tsMultiSearch(
    [
      {
        ...matchParams(text.trim()),
        highlight_full_fields: "name",
        per_page: "6",
        sort_by: buildSortBy("installs", true),
        filter_by: buildFilterBy({ hideForks: true })!,
      },
      ...(ownerPart(text) ? [publisherParams(text)] : []),
    ],
    "suggestions",
    signal,
  );
  if (!skills || isSearchError(skills))
    throw new Error(`Typesense suggestions: ${skills?.error ?? "no answer"}`);
  return {
    hits: (skills.hits ?? []).map(toSkillHit),
    publishers:
      publishers && !isSearchError(publishers)
        ? toPublishers(text, publishers)
        : [],
  };
}

/** The search a picker's counts cover: the current one minus its own filter. */
export interface FacetScope {
  query: string;
  searchDescriptions: boolean;
  filters: SkillFilters;
}

/** Value counts for one field over `scope`. `facetQuery` is the Publisher
 *  typeahead's prefix; only values with matching skills come back. */
export function listFacetCounts(
  facetField: "owner" | "tags",
  opts: {
    scope: FacetScope;
    facetQuery?: string;
    signal?: AbortSignal;
  },
): Promise<FacetCount[]> {
  return facetCounts(facetField, field(facetField), opts);
}

/** How many skills over `scope` have installs from each edge up to the next one. The
 *  last goes on for ever. */
export async function countByInstalls(
  edges: readonly number[],
  opts: { scope: FacetScope; signal?: AbortSignal },
): Promise<number[]> {
  const ranges = edges.map(
    (from, i) => `${i}:[${from}, ${edges[i + 1] ?? INT32_MAX}]`,
  );
  const counts = await facetCounts(
    "installs",
    `${field("installs")}(${ranges.join(", ")})`,
    opts,
  );
  return edges.map(
    (_, i) => counts.find((c) => c.value === String(i))?.count ?? 0,
  );
}

const INT32_MAX = 2_147_483_647;

async function facetCounts(
  facetField: "owner" | "tags" | "installs",
  facetBy: string,
  opts: {
    scope: FacetScope;
    facetQuery?: string;
    signal?: AbortSignal;
  },
): Promise<FacetCount[]> {
  const { query, searchDescriptions, filters } = opts.scope;
  const match = matchParams(query, searchDescriptions);
  const params: TsParams = {
    ...match,
    per_page: "0",
    facet_by: facetBy,
    max_facet_values: "250",
    // Left to choose, it estimates over a big set of results, and whole install ranges
    // come back empty. Exact takes no longer.
    facet_strategy: "exhaustive",
  };
  const filterBy = buildFilterBy(filters);
  if (filterBy) params.filter_by = filterBy;
  if (opts.facetQuery) params.facet_query = `${facetField}:${opts.facetQuery}`;

  // When the results list shows nothing (typo fallback), count nothing.
  const { raw, hiddenCount } = await searchWithFallbackCheck(
    params,
    match,
    query,
    filters,
    "facet",
    opts.signal,
    true,
  );
  if (hiddenCount !== undefined) return [];
  return (
    raw.facet_counts?.find((f) => f.field_name === facetField)?.counts ?? []
  );
}

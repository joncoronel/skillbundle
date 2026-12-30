import { startTransition } from "react";
import {
  createParser,
  parseAsArrayOf,
  parseAsBoolean,
  parseAsInteger,
  parseAsString,
  parseAsStringLiteral,
  type inferParserType,
  type UrlKeys,
} from "nuqs";
import {
  parseSkillsParam,
  serializeSkillsParam,
  type SkillRef,
} from "@/lib/compare";
import { CATEGORY_KEYS } from "@shared/categories";
import { CATEGORY_FILTER_KEY } from "@/lib/skill-urls";

// Shared debounce duration for all search inputs. Picked
// short enough to feel responsive on a typing pause, long enough that mid-
// word keystrokes don't fire a fetch.
export const SEARCH_DEBOUNCE_MS = 200;

// -- Home page (/) parsers --

const modeValues = ["text", "repo"] as const;
export type ModeValue = (typeof modeValues)[number];
export const modeParser = parseAsStringLiteral(modeValues).withDefault("text");

export const searchQueryParser = parseAsString.withDefault("");
export const repoUrlParser = parseAsString.withDefault("");

// Which list the home page shows under the search box. null = Popular.
const leaderboardViewValues = ["hot", "trending"] as const;
export type LeaderboardViewValue = (typeof leaderboardViewValues)[number];
export const leaderboardViewParser = parseAsStringLiteral(
  leaderboardViewValues,
);

// Catalog sort. Deliberately NO .withDefault(): null means "auto" — the UI
// resolves it (autoSort in src/components/explorer-state.tsx: "relevance" for a
// description search, "installs" otherwise), and only an explicit user choice
// is reflected in the URL. Trending/Hot are
// NOT sorts (they're subset ranks on ~60/~30 rows) — they are
// lists of their own on the home page. "recent"/"rising" join once the Typesense sync
// populates contentUpdatedAt/momentum7d (see docs/search-overhaul.md).
const catalogSortValues = ["relevance", "installs"] as const;
export type CatalogSortValue = (typeof catalogSortValues)[number];
export const catalogSortParser = parseAsStringLiteral(catalogSortValues);

// Catalog filters. Every filter's broadest value is the default and stays
// absent from the URL — the URL only records explicit narrowing.
export const officialFilterParser = parseAsBoolean.withDefault(false);
// Any-of verdicts, as the icon on each skill shows them: the worst one, if auditors
// disagree. "unknown" is mostly nobody having looked.
export const VERDICTS = ["pass", "warn", "fail", "unknown"] as const;
export type Verdict = (typeof VERDICTS)[number];
export const auditFilterParser = createParser<Verdict[]>({
  parse: (value) => {
    // Links from before Dec 2026, when this was one choice of two.
    const asked = value === "nofail" ? "pass,warn,unknown" : value;
    return VERDICTS.filter((v) => asked.split(",").includes(v));
  },
  serialize: (verdicts) => verdicts.join(","),
  eq: (a, b) => a.join() === b.join(),
})
  .withDefault([])
  .withOptions({ clearOnDefault: true });
// Lifetime installs, from `min` up to but not including `max`. The slider has its own
// steps; an address can have any whole number.
export const minInstallsParser = parseAsInteger;
export const maxInstallsParser = parseAsInteger;
// Publisher (owner) narrowing — any-of a set of owner slugs (e.g.
// ["vercel-labs","anthropics"]). Comma-separated in the URL (?pub=a,b); [] = any.
export const publisherParser = parseAsArrayOf(parseAsString)
  .withDefault([])
  .withOptions({ clearOnDefault: true });
// Any-of category keys (?cat=testing,security). Unknown keys are dropped at
// parse, so a stale URL can't send a filter that matches nothing.
export const categoryParser = parseAsArrayOf(
  parseAsStringLiteral(CATEGORY_KEYS),
)
  .withDefault([])
  .withOptions({ clearOnDefault: true });
// Search scope. Default (false) searches skill names and publishers; opt in
// to also search descriptions. A preference, not a filter — not part of "active
// filters" / Clear.
export const searchDescriptionsParser = parseAsBoolean.withDefault(false);
// true = hide skills whose SKILL.md fetch failed (install command may break).
export const brokenFilterParser = parseAsBoolean.withDefault(false);
// The home page's full URL-state surface as ONE useQueryStates map. Writes
// that trigger list re-renders go through startTransition (non-urgent) so the
// controls stay responsive; textQuery/repoUrl stay urgent — they drive
// controlled inputs — and view swaps a list.
export const homeParamParsers = {
  mode: modeParser.withOptions({ startTransition }),
  textQuery: searchQueryParser,
  repoUrl: repoUrlParser,
  sortParam: catalogSortParser.withOptions({ startTransition }),
  official: officialFilterParser.withOptions({ startTransition }),
  category: categoryParser.withOptions({ startTransition }),
  publisher: publisherParser.withOptions({ startTransition }),
  audit: auditFilterParser.withOptions({ startTransition }),
  minInstalls: minInstallsParser.withOptions({ startTransition }),
  maxInstalls: maxInstallsParser.withOptions({ startTransition }),
  searchDescriptions: searchDescriptionsParser.withOptions({ startTransition }),
  broken: brokenFilterParser.withOptions({ startTransition }),
  view: leaderboardViewParser,
} as const;

// Short URL keys, so state names can be readable while URLs stay terse.
export const homeParamUrlKeys = {
  mode: "mode",
  textQuery: "q",
  repoUrl: "repo",
  sortParam: "sort",
  official: "official",
  category: CATEGORY_FILTER_KEY,
  publisher: "pub",
  audit: "audit",
  minInstalls: "min",
  maxInstalls: "max",
  searchDescriptions: "desc",
  broken: "broken",
  view: "view",
} as const satisfies UrlKeys<typeof homeParamParsers>;

export type HomeParams = inferParserType<typeof homeParamParsers>;

// -- Compare page (/compare) parsers --

export const compareSkillsParser = createParser<SkillRef[]>({
  parse: (value) => parseSkillsParam(value),
  serialize: serializeSkillsParam,
  eq: (a, b) => serializeSkillsParam(a) === serializeSkillsParam(b),
}).withDefault([]);

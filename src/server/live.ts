import { createServerFn } from "@tanstack/react-start";
import { setResponseHeaders } from "@tanstack/react-start/server";
import { isBlockedSource } from "@shared/blockedSources";
import { MAX_COMPARE_SKILLS } from "@/lib/compare";
import { MAX_SELECTED_SKILLS } from "@/lib/selection-core";
import type { SkillRef } from "@/lib/catalog-types";
import { HOME_POPULAR_TAG } from "@/lib/cache-tags";
import { HOT_ROWS, TRENDING_ROWS } from "@/lib/list-sizes";
import { liveCacheHeaders, listingCacheHeaders } from "./cache-headers";
import { database, optionalVectors } from "./d1/bindings";
import {
  getAudits,
  getSkill,
  getSkillCopies,
  getWellKnownIndexes,
} from "./d1/catalog";
import {
  getCompareInsights,
  getInsights,
  isPopularCursor,
  listLeaderboard,
  listPopular,
} from "./d1/live";
import { getSimilarSkills } from "./d1/similar";
import { skillRef, text } from "./input";

/**
 * What the browser asks for after a page has opened, as GET calls that Workers Cache
 * can answer. src/lib/live-queries.ts is how components use them.
 *
 * Headers are set only once the data is in (src/server/listings.ts says why).
 */

function sourceList(input: string[]): string[] {
  if (!Array.isArray(input) || input.length > MAX_SELECTED_SKILLS)
    throw new Error("invalid input");
  return input.map((source) => text(source));
}

/** Sets the cache headers and passes the answer on. */
function live<T>(answer: T, seconds?: number): T {
  setResponseHeaders(new Headers(liveCacheHeaders(seconds)));
  return answer;
}

/** A skill's count, rank and last 90 days. */
export const fetchInsights = createServerFn({ method: "GET" })
  .validator(skillRef)
  .handler(async ({ data: ref }) => live(await getInsights(database(), ref)));

export const fetchCompareInsights = createServerFn({ method: "GET" })
  .validator((refs: SkillRef[]) => {
    if (!Array.isArray(refs) || refs.length > MAX_COMPARE_SKILLS)
      throw new Error("invalid input");
    return refs.map((ref) => skillRef(ref));
  })
  .handler(async ({ data: refs }) =>
    live(await getCompareInsights(database(), refs)),
  );

/** One skill with its text, for the side panel and a compare column. */
export const fetchSkill = createServerFn({ method: "GET" })
  .validator(skillRef)
  .handler(async ({ data: { source, skillId } }) =>
    live(await getSkill(database(), source, skillId)),
  );

export const fetchAudits = createServerFn({ method: "GET" })
  .validator(skillRef)
  .handler(async ({ data: { source, skillId } }) =>
    live(await getAudits(database(), source, skillId)),
  );

export const fetchCopies = createServerFn({ method: "GET" })
  .validator(skillRef)
  .handler(async ({ data: { source, skillId } }) =>
    live(await getSkillCopies(database(), source, skillId)),
  );

/** It only moves when a file or the catalog does, so a day is fresh enough. */
export const fetchSimilar = createServerFn({ method: "GET" })
  .validator(skillRef)
  .handler(async ({ data: ref }) => {
    const similar = await getSimilarSkills(database(), optionalVectors(), ref);
    // None is mostly a skill just added, whose category is on its way.
    return live(similar, similar.length > 0 ? 86_400 : 60);
  });

/** The jobs refresh both boards every hour, so an hour's cache could be two behind. */
const LEADERBOARD_SECONDS = 600;
const LEADERBOARD_ROWS = { hot: HOT_ROWS, trending: TRENDING_ROWS };

export const fetchLeaderboard = createServerFn({ method: "GET" })
  .validator((board: "hot" | "trending") => {
    if (board !== "hot" && board !== "trending")
      throw new Error("invalid input");
    return board;
  })
  .handler(async ({ data: board }) =>
    live(
      await listLeaderboard(database(), board, LEADERBOARD_ROWS[board]),
      LEADERBOARD_SECONDS,
    ),
  );

/** The popular list after the page's first 30. Cached and cleared like the home page
 *  itself, so the pages keep matching up. */
export const fetchPopular = createServerFn({ method: "GET" })
  .validator((cursor: string) => {
    if (typeof cursor !== "string" || !isPopularCursor(cursor))
      throw new Error("invalid input");
    return cursor;
  })
  .handler(async ({ data: cursor }) => {
    const page = await listPopular(database(), cursor);
    setResponseHeaders(new Headers(listingCacheHeaders(HOME_POPULAR_TAG)));
    return page;
  });

export const fetchWellKnownIndexes = createServerFn({ method: "GET" })
  .validator(sourceList)
  .handler(async ({ data: sources }) =>
    live(await getWellKnownIndexes(database(), sources)),
  );

/** Which of these sources are blocked. The list is in the code, so this needs no
 *  database. */
export const fetchBlockedSources = createServerFn({ method: "GET" })
  .validator(sourceList)
  .handler(async ({ data: sources }) => live(sources.filter(isBlockedSource)));

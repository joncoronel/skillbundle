import { createServerFn } from "@tanstack/react-start";
import { setResponseHeaders } from "@tanstack/react-start/server";
import { isBlockedSource } from "@convex/lib/blockedSources";
import { MAX_COMPARE_SKILLS } from "@/lib/compare";
import { MAX_SELECTED_SKILLS } from "@/lib/selection-core";
import type { SkillRef } from "@/lib/catalog-types";
import { HOME_POPULAR_TAG } from "@/lib/cache-tags";
import { liveCacheHeaders, listingCacheHeaders } from "./cache-headers";
import { database } from "./d1/bindings";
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

/**
 * What the browser asks for after a page has opened, as GET calls that Workers Cache
 * can answer. src/lib/live-queries.ts is how components use them. All but
 * `fetchBlockedSources` need a build that reads D1.
 *
 * Headers are set only once the data is in (src/server/listings.ts says why).
 */

const MAX_TEXT = 300;
const isText = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= MAX_TEXT;

function skillRef(input: SkillRef): SkillRef {
  if (!isText(input?.source) || !isText(input?.skillId))
    throw new Error("invalid input");
  return { source: input.source, skillId: input.skillId };
}

function sourceList(input: string[]): string[] {
  if (
    !Array.isArray(input) ||
    input.length > MAX_SELECTED_SKILLS ||
    !input.every(isText)
  )
    throw new Error("invalid input");
  return input;
}

/** Sets the cache headers and passes the answer on. */
function live<T>(answer: T, seconds?: number): T {
  setResponseHeaders(new Headers(liveCacheHeaders(seconds)));
  return answer;
}

/** A skill's count, rank and history. `limit` caps the days. */
export const fetchInsights = createServerFn({ method: "GET" })
  .validator((input: SkillRef & { limit?: number }) => {
    const { limit } = input;
    if (limit !== undefined && !(Number.isInteger(limit) && limit > 0))
      throw new Error("invalid input");
    return { ...skillRef(input), limit };
  })
  .handler(async ({ data: { limit, ...ref } }) =>
    live(await getInsights(database(), ref, limit)),
  );

export const fetchCompareInsights = createServerFn({ method: "GET" })
  .validator((refs: SkillRef[]) => {
    if (!Array.isArray(refs) || refs.length > MAX_COMPARE_SKILLS)
      throw new Error("invalid input");
    return refs.map(skillRef);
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

/** The jobs refresh both boards every hour, so an hour's cache could be two behind. */
const LEADERBOARD_SECONDS = 600;
const LEADERBOARD_ROWS = { hot: 30, trending: 60 };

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
 *  database, and works whichever one the build reads. */
export const fetchBlockedSources = createServerFn({ method: "GET" })
  .validator(sourceList)
  .handler(async ({ data: sources }) => live(sources.filter(isBlockedSource)));

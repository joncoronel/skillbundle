/**
 * Every cache tag in the app, in one place: the values pages send in their
 * `Cache-Tag` header (src/server/cache-headers.ts) and Convex purges through
 * `/api/revalidate` (src/routes/api/revalidate.ts).
 *
 * Deliberately dependency-free (no server-only import, no Convex imports) so
 * that the server functions, the routes and the `/api/revalidate` allowlist
 * can all import it without dragging a module graph along. `src/lib/skill-cache.ts`
 * has the reasoning behind the skill tags; this module is just the vocabulary.
 *
 * `convex/lib/revalidate.ts` and `convex/lib/pageRevalidation.ts` import from
 * here directly, so the two sides are one source of truth rather than a mirror.
 * `tests/revalidate-route.test.ts` covers the route's half.
 */

/**
 * The home page's popular rail, pinged by the sync cron.
 *
 * Hot and Trending had tags here too, until those two moved to a client fetch
 * inside the leaderboard sheet (they render nowhere else, and the sheet starts
 * closed). No cached page shows them any more, so a tag for them would be a
 * ping with no reader.
 */
export const HOME_POPULAR_TAG = "home-popular";

/**
 * The listing pages: org, repo, `/site/` and `/official` pages, and the
 * well-known index. They show install counts and filter on `isDelisted` and
 * the curated rollup. Churns catalog-wide every morning by design: syncSkills
 * rewrites the whole leaderboard.
 *
 * Skill pages no longer carry it (Dec 2026, plans/010-skill-page-cache.md).
 * They carry `skillPageTag` instead, so the daily sync no longer rebuilds them.
 */
export const SKILL_SYNC_TAG = "skill-sync";

/** The complete set of shared tags `/api/revalidate` will accept. */
export const SITE_TAGS = [HOME_POPULAR_TAG, SKILL_SYNC_TAG] as const;

export type SiteTag = (typeof SITE_TAGS)[number];

/**
 * One skill's page: its Overview and tabs, cached whole with everything they
 * read on the server (`loadSkill`, `loadAudits`, `loadSkillRelations` in
 * src/lib/skill-cache.ts).
 *
 * Cleared only when something that page shows actually changed: content,
 * description, name, the delisted / fetch-error / GitHub-only / curated flags,
 * versions, or an audit verdict. Convex queues it (convex/lib/pageRevalidation.ts)
 * and a cron drains the queue to `/api/revalidate`. Install counts are not in
 * this list: the page loads them live in the browser.
 *
 * The 256-character cap dates from Next.js, which ignored longer tags. It is
 * well inside what `skillPageCacheHeaders` accepts
 * (src/server/cache-headers.ts). A source + skill id that long is hashed
 * instead. A hash collision only clears an extra page.
 */
export function skillPageTag(source: string, skillId: string): string {
  const tag = `${SKILL_PAGE_TAG_PREFIX}${source}/${skillId}`;
  return tag.length <= MAX_TAG_LENGTH
    ? tag
    : `${SKILL_PAGE_HASHED_PREFIX}${fnv1a(tag)}`;
}

/** Would `/api/revalidate` accept this as a skill page tag? */
export function isSkillPageTag(tag: string): boolean {
  return (
    tag.length <= MAX_TAG_LENGTH &&
    ((tag.startsWith(SKILL_PAGE_TAG_PREFIX) &&
      tag.length > SKILL_PAGE_TAG_PREFIX.length) ||
      (tag.startsWith(SKILL_PAGE_HASHED_PREFIX) &&
        /^[0-9a-f]{8}$/.test(tag.slice(SKILL_PAGE_HASHED_PREFIX.length))))
  );
}

const SKILL_PAGE_TAG_PREFIX = "skill:";
const SKILL_PAGE_HASHED_PREFIX = "skill#";
const MAX_TAG_LENGTH = 256;

/** 32-bit FNV-1a, as 8 hex digits. Pure, so both sides agree. */
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

import { SKILL_SYNC_TAG } from "@/lib/cache-tags";

/**
 * Cache headers for a skill page and its data call.
 *
 * - `Cloudflare-CDN-Cache-Control` is what Workers Cache obeys, and Cloudflare
 *   strips it before the browser sees it. Fresh for a week, then served stale
 *   for up to 30 days while the Worker refreshes it in the background: the same
 *   lifetime as `cacheLife("weeks")` on Next. Never `s-maxage`, which turns
 *   stale-while-revalidate off on Workers.
 * - `Cache-Control` is for the browser: always check back, so a purge shows up
 *   on the next visit.
 * - `Cache-Tag` is what a purge matches (src/routes/api/revalidate.ts). Tags
 *   must be printable ASCII, and an invalid one is dropped silently, so a page
 *   whose tag would not survive is sent without one and relies on its TTL.
 * - `short`: an hour instead of a week, for a page built while one of its
 *   side fetches failed (the GitHub star count). Next gave that fetch its own
 *   one-hour life through `cacheLife`; a whole-page cache can only shorten
 *   the whole page, so the next rebuild retries it. The page itself is fine
 *   to show meanwhile, just without the stars.
 * - `X-Cache-Policy` (`week` or `hour`) says which of the two this response
 *   asked for. Cloudflare strips the header above, so without this nothing
 *   outside the Worker can tell. Cached along with the page, so a HIT shows
 *   the policy the entry was stored under.
 */
export function skillPageCacheHeaders(
  tag: string,
  { short = false }: { short?: boolean } = {},
): Record<string, string> {
  const headers: Record<string, string> = {
    "Cloudflare-CDN-Cache-Control": short
      ? "public, max-age=3600, stale-while-revalidate=3600"
      : "public, max-age=604800, stale-while-revalidate=2592000",
    "Cache-Control": "public, max-age=0, must-revalidate",
    "X-Cache-Policy": short ? "hour" : "week",
  };
  if (/^[\x21-\x7e]{1,1024}$/.test(tag) && !tag.includes(",")) {
    headers["Cache-Tag"] = tag;
  }
  return headers;
}

/**
 * Cache headers for a page that is the same for everyone and only changes
 * when the app is deployed: pricing, legal pages, and the shells of
 * client-rendered pages (dashboard, compare, auth). Per-user data on those
 * loads in the browser, and Clerk never runs on the server, so there is no
 * cookie to make the response private. A week, like a skill page, with no
 * tag: a deploy starts a new Worker version with an empty cache anyway.
 */
export function staticPageCacheHeaders(): Record<string, string> {
  return {
    "Cloudflare-CDN-Cache-Control":
      "public, max-age=604800, stale-while-revalidate=2592000",
    "Cache-Control": "public, max-age=0, must-revalidate",
    "X-Cache-Policy": "static",
  };
}

/**
 * Cache headers for a listing page (org, repo, well-known site) and its data
 * call.
 *
 * Listings show install counts, which change every day, so they get Next's
 * `cacheLife("days")`: fresh a day, then served stale up to a week while the
 * Worker refreshes. They carry the catalog-wide `skill-sync` tag
 * (SKILL_SYNC_TAG), which Convex already pings after the daily sync, curated
 * refreshes and reconciles (convex/lib/revalidate.ts). One purge of that tag
 * clears every listing at once, as it cleared their `'use cache'` entries on
 * Next. Skill pages don't carry it: their install counts load live.
 *
 * Other catalog pages use the same "day" lifetime with their Next tag, or
 * none: home is `home-popular` (HOME_POPULAR_TAG), `/official` is
 * `skill-sync`, and the category pages are untagged (Typesense-backed and
 * untagged on Next too, so they simply expire).
 */
export function listingCacheHeaders(
  tag: string | null = SKILL_SYNC_TAG,
): Record<string, string> {
  return {
    "Cloudflare-CDN-Cache-Control":
      "public, max-age=86400, stale-while-revalidate=604800",
    "Cache-Control": "public, max-age=0, must-revalidate",
    ...(tag ? { "Cache-Tag": tag } : {}),
    "X-Cache-Policy": "day",
  };
}

/**
 * Headers for a page that must never be served from a cache: the bundle page
 * and its data call.
 *
 * A bundle's owner can make it private or delete it at any moment, and that
 * switch is the bundle's only privacy control (see `updateBundleVisibility`
 * in convex/bundles.ts). A cached copy would keep showing its name,
 * description and skills to anyone with the link until it expired, and
 * stale-while-revalidate stretches that to the first visit after the change,
 * however late. Next never cached the bundle page either (it read the
 * visitor's cookie), so this is the same behaviour, at the cost of one Convex
 * round trip per visit. Purging a per-bundle tag on change was the
 * alternative; it still leaves a window of seconds and needs Convex to reach
 * the Worker.
 */
export function uncachedPageHeaders(): Record<string, string> {
  return {
    "Cloudflare-CDN-Cache-Control": "no-store",
    "Cache-Control": "private, no-store",
    "X-Cache-Policy": "none",
  };
}

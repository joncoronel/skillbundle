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
 */
export function skillPageCacheHeaders(tag: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Cloudflare-CDN-Cache-Control":
      "public, max-age=604800, stale-while-revalidate=2592000",
    "Cache-Control": "public, max-age=0, must-revalidate",
  };
  if (/^[\x21-\x7e]{1,1024}$/.test(tag) && !tag.includes(",")) {
    headers["Cache-Tag"] = tag;
  }
  return headers;
}

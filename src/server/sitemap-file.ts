import { sitemapFileResponse } from "@/lib/sitemap-files";
import { listingCacheHeaders } from "./cache-headers";

/**
 * One sitemap file, `/sitemap-<id>.xml` (lib/sitemap-files.ts builds it).
 * One route per file, as on Next (src/routes/(meta)/sitemap-<id>[.]xml.ts
 * here, app/sitemap-<id>.xml/route.ts there). TanStack's documented
 * prefix/suffix param (`sitemap-{$id}[.]xml.ts`) was tried: it works under
 * any other path, but at the top level the router ranks the `/$org/` index
 * route first (index routes sort first, per the route-matching guide), so
 * `/sitemap-0.xml` reached the org page. A new entry in SITEMAP_FILES needs its route
 * in both apps, or the index lists a URL that 404s.
 *
 * Next cached the catalog walk with `cacheLife("days")` and no tag. Same here
 * on the response: a day, then served stale up to a week while it refreshes,
 * untagged. lib/sitemap-files.ts explains why a day late is fine and why no
 * catalog tag should clear it. A deploy starts the cache empty, so the first
 * request for each file after one pays a walk of its range.
 */
export async function sitemapFile(id: number): Promise<Response> {
  const body = await (await sitemapFileResponse(id)).text();
  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      ...listingCacheHeaders(null),
    },
  });
}

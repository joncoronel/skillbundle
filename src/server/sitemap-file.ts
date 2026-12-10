import { sitemapFileXml } from "~/lib/sitemap-files";
import { listingCacheHeaders } from "./cache-headers";

/**
 * One sitemap file, `/sitemap-<id>.xml` (src/lib/sitemap-files.ts builds it). One
 * route per file (src/routes/(meta)/sitemap-<id>[.]xml.ts). TanStack's
 * documented prefix/suffix param (`sitemap-{$id}[.]xml.ts`) was tried: it works
 * under any other path, but at the top level the router ranks the `/$org/`
 * index route first (index routes sort first, per the route-matching guide), so
 * `/sitemap-0.xml` reached the org page. A new entry in SITEMAP_FILES needs its
 * route file, or the index lists a URL that 404s.
 *
 * The response is cached a day, then served stale up to a week while it
 * refreshes, untagged. src/lib/sitemap-files.ts explains why a day late is fine and
 * why no catalog tag should clear it. A deploy starts the cache empty, so the
 * first request for each file after one pays a walk of its range.
 */
export async function sitemapFile(id: number): Promise<Response> {
  return new Response(await sitemapFileXml(id), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      ...listingCacheHeaders(null),
    },
  });
}

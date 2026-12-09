import { SITEMAP_FILES } from "@/lib/sitemap-entries";
import { sitemapFileUrl } from "@/lib/sitemap-files";

/**
 * The sitemap index. Lists the files served at `/sitemap-<id>.xml`
 * (src/routes/(meta)/sitemap-<id>[.]xml.ts, all calling `sitemapFileResponse`
 * in lib/sitemap-files.ts).
 *
 * It lives at `/sitemap.xml` because that is the URL robots.txt advertises
 * (src/server/robots.ts) and the one submitted to Search Console in Sep 2026. Keeping
 * it there means neither has to change.
 *
 * It reads nothing at request time, so it changes only when SITEMAP_FILES
 * does (its route caches it like a static page). No `<lastmod>`: each file's
 * own entries carry theirs.
 */
export function GET(): Response {
  const entries = SITEMAP_FILES.map(
    (_, id) => `  <sitemap><loc>${sitemapFileUrl(id)}</loc></sitemap>`,
  ).join("\n");
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</sitemapindex>
`;
  return new Response(body, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}

import "@tanstack/react-start/server-only";
import { SITE_URL } from "@/lib/site-url";
import {
  buildSitemapEntries,
  SITEMAP_FILES,
  type SitemapEntry,
} from "@/lib/sitemap-entries";
import { LISTED_MIN_INSTALLS } from "@/lib/search-engines";
import { database } from "@/server/d1/bindings";
import { listSitemapRows } from "@/server/d1/catalog";

/**
 * The catalog sitemap: the skills with LISTED_MIN_INSTALLS or more, plus the
 * directory pages above them. `src/server/robots.ts` advertises it.
 *
 * ── Why this exists: traffic, not the bill ────────────────────────────────
 *
 * Measured in Vercel Observability (the host then) on 2026-08-12, over 24h:
 * **Googlebot made ONE request** to the whole site. Bingbot 17, Applebot 20. A
 * ~16k-page catalog that Google is not crawling earns no organic search
 * traffic, and organic search is the discovery path this product depends on.
 * That is the reason this file exists. It is a growth problem, not an
 * infrastructure one.
 *
 * Do NOT re-frame it as a caching win — the trap this feature was written into
 * twice, including by the TODO entry that specified it. `lastmod` letting
 * crawlers skip unchanged pages is a real effect but a weak one, because a
 * crawl is a sweep over DISTINCT URLs: a crawler has no reason to fetch the
 * same skill page twice, so its requests are uncacheable by construction no
 * matter what this file says. (Same day: skill detail pages cache at 5.3%,
 * against 97% for `/compare`, one URL absorbing all its traffic. Same code,
 * same settings — the only variable is how many URLs the traffic splits
 * across.) If this lands and the bill does not move, that is expected.
 *
 * `lastmod` still earns its place as the second-order effect rather than the
 * headline: it tells a crawler which of ~16k pages are worth returning to.
 * Google honours it only partially, so treat that as real but unquantified.
 * `changefreq` and `priority` are omitted deliberately: Google ignores both
 * outright, and a wrong `changefreq` is worse than none.
 *
 * One interaction with src/server/robots.ts, worth knowing before anyone reads a slow
 * Bing crawl as a fault: the wildcard rule there carries `crawlDelay: 10`.
 * Googlebot ignores it (it uses its own Search Console budget), but Bing
 * honours it, and ~6,500 URLs at 10s/request is ~18h for one compliant pass.
 * Fine for a continuous process; surprising if you expect a sitemap to be
 * consumed in one sitting.
 *
 * ── Caching ───────────────────────────────────────────────────────────────
 *
 * Workers Cache keeps each file for a day (src/server/sitemap-file.ts), so crawlers
 * cost a cache read. Each deploy starts with an empty cache (docs/architecture.md
 * §1, "Deploys and version skew"), so the first request for a file after one reads
 * its range from the database, in one query.
 *
 * No cache tag, deliberately. Staleness is the one thing a sitemap can afford: the
 * response is fresh for a day, then served stale for up to a week while the Worker
 * makes a new one (`listingCacheHeaders`, src/server/cache-headers.ts). A page that is
 * a day late to appear waits a day to be submitted, and a removed one answers 404. On
 * Next it was cleared with a catalog-wide content tag, about four times every morning,
 * and each clearing made the next crawler wait. If something later needs same-day
 * submission, add a sitemap tag and ping it from exactly one place.
 *
 * ── Size ──────────────────────────────────────────────────────────────────
 *
 * A file over 50,000 URLs is rejected whole, and the full catalog passed that in Dec
 * 2026 (~123k URLs). So it is split into files served at `/sitemap-<id>.xml`: file 0
 * holds the site's own pages, files 1+ one range of source names each, and
 * `/sitemap.xml` is an index of them (src/server/sitemap-index.ts). The split points
 * and their measured sizes live on SITEMAP_FILES in src/lib/sitemap-entries.ts. The
 * installs floor brought it down to ~6,500 URLs (Dec 26 2026).
 */

/** The public URL of file `id`. The index and the tests both use it. */
export function sitemapFileUrl(id: number): string {
  return `${SITE_URL}/sitemap-${id}.xml`;
}

const XML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

/**
 * `<urlset>` for a list of entries. Escaped (Next's own sitemap serializer,
 * which this replaced, was not; see src/lib/sitemap-entries.ts): the URLs are
 * already percent-encoded, so this is a second layer, not the only one.
 */
export function toUrlsetXml(entries: SitemapEntry[]): string {
  const escape = (s: string) => s.replace(/[&<>"']/g, (c) => XML_ESCAPES[c]);
  const urls = entries.map(({ url, lastModified }) => {
    const lastmod =
      lastModified === undefined
        ? ""
        : `<lastmod>${new Date(lastModified).toISOString()}</lastmod>`;
    return `<url><loc>${escape(url)}</loc>${lastmod}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`;
}

/**
 * The XML for `/sitemap-<id>.xml`. Each file has its own route
 * (`src/routes/(meta)/sitemap-<id>[.]xml.ts`) that calls this through
 * `sitemapFile` (src/server/sitemap-file.ts), which builds the response.
 *
 * Why root-level files: the index has to stay at `/sitemap.xml`, where
 * robots.txt and Search Console point, and a nested `/sitemap/` folder is a
 * poor home anyway: the sitemaps protocol limits a file to URLs under its own
 * folder. A GitHub org can't contain a `.`, so `sitemap-0.xml` can't shadow an
 * `/[org]` page.
 */
export async function sitemapFileXml(id: number): Promise<string> {
  const file = SITEMAP_FILES[id];
  const entries = !file
    ? []
    : file.kind === "site"
      ? buildSitemapEntries([], SITE_URL)
      : await catalogEntries(file.fromSource, file.toSource);
  return toUrlsetXml(entries);
}

async function catalogEntries(
  fromSource: string | undefined,
  toSource: string | undefined,
): Promise<SitemapEntry[]> {
  const rows = await listSitemapRows(
    database(),
    fromSource,
    toSource,
    LISTED_MIN_INSTALLS,
  );
  // A sitemap that is missing rows is still valid XML, so this is the only trace.
  console.log(
    `[sitemap] range=[${fromSource ?? ""},${toSource ?? ""}) rows=${rows.length}`,
  );
  return buildSitemapEntries(rows, SITE_URL, { sitePages: false });
}

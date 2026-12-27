import "@tanstack/react-start/server-only";
import { fetchQuery } from "@/lib/convex-server";
import type { FunctionReturnType } from "convex/server";
import { api } from "@convex/_generated/api";
import { CATALOG_MAX_ROWS, maxIterForRows } from "@convex/lib/pagination";
import { IS_PRODUCTION_DEPLOYMENT } from "@/lib/deployment-env";
import { USE_D1 } from "@/lib/backend";
import { SITE_URL } from "@/lib/site-url";
import {
  buildSitemapEntries,
  SITEMAP_FILES,
  SITEMAP_MIN_INSTALLS,
  type SitemapEntry,
  type SitemapSkillRow,
} from "@/lib/sitemap-entries";
import { database } from "@/server/d1/bindings";
import { listSitemapRows } from "@/server/d1/catalog";

/**
 * The catalog sitemap: the skills with SITEMAP_MIN_INSTALLS or more, plus the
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
 * ── What it costs, and where that cost actually lands ─────────────────────
 *
 * The naive version of this route is a net loss: ~16k skills enumerated per
 * request, times however often crawlers ask. Caching the response is what
 * makes it safe against CRAWLERS: Workers Cache keeps each file for a day
 * (src/server/sitemap-file.ts), so generation is per cache entry, not per
 * request, and the crawler-facing cost is a cache read of the XML.
 *
 * What the cache does NOT amortise is deploys. Each Worker version starts
 * with an empty cache (docs/architecture.md §1, "Deploys and version skew"),
 * so after every deployment the first request for each file pays a walk of
 * its range. One full walk was ~21 MB of Convex database bandwidth in Aug
 * 2026: ~16k rows at ~1.3 KB each, and the WHOLE `skillSummaries` document is
 * billed even though `listSitemapEntries` returns six fields. Convex charges
 * bytes read, not bytes projected.
 *
 * Measured 2026-08-16, on Next and Vercel, and the counts are PER CONVEX
 * DEPLOYMENT, not shared: prod took ~24 walks/day (~21 MB each) and dev ~28
 * (~18 MB each), so each of the two independently reached **~500 MB/day**.
 * Prod's ~24 was ~20 deployments (4 production plus 16 Vercel previews, which
 * built against the prod Convex URL) and ~4 tag pings. Dev's ~28 was local
 * builds and e2e runs, because Next walked the sitemap at build time. Hence
 * the production gate in `catalogEntries` below: that gate, not the tag
 * change, is what moved the number. Deploy frequency is the dominant term
 * here and no caching arrangement can absorb it, so do not go looking for
 * one.
 *
 * If this ever needs to get cheaper again, the remaining lever is the ~1.3 KB
 * row, NOT the frequency: a slim projection table (source, skillId, lastmod)
 * would cut a walk to ~2.5 MB. That would be a third denormalization tier
 * after skills → skillSummaries, with a write path to keep in sync, so it is
 * deliberately not done yet. Re-measure before reaching for it.
 *
 * ── No cache tag, deliberately ────────────────────────────────────────────
 *
 * This route is not tag-invalidated at all. On Next it used to ride
 * "skill-content", on the reasoning that both things which move this file —
 * the URL SET (a skill added or delisted) and the `lastmod` values (content
 * moved) — are "skill-content" events. That much is true; the cost was wrong.
 * Every ping made the next crawler block on a full catalog walk, and the
 * content chain fired that tag ~4x every morning even on days when no
 * SKILL.md moved.
 *
 * A day's lifetime fits better than any ping, because staleness is the one
 * thing a sitemap can afford. The response is fresh for a day, then served
 * stale for up to a week while the Worker regenerates it in the background
 * (`listingCacheHeaders`, src/server/cache-headers.ts). A URL up to a day late
 * to appear (or to leave) costs next to nothing: a new page waits a day to be
 * submitted, and a removed one answers 404. The weekly
 * `isDuplicate` flip, never covered by a publisher anyway, falls under the
 * same rule.
 *
 * Both behaviors are request-driven, not timer-driven, so "nobody ever waits"
 * is not quite a guarantee: after a week with NO traffic the entry is gone,
 * and the next request regenerates it while the crawler waits. So is the
 * first request after each deploy. At the crawl rate measured above a quiet
 * week is conceivable; neither case costs more than one slow response.
 *
 * If something later needs same-day submission of a new URL, add a
 * sitemap-specific tag and ping it from exactly one place. Do not re-attach
 * this to a catalog-wide content tag.
 *
 * ── Size ──────────────────────────────────────────────────────────────────
 *
 * **18,701 URLs / 2.4 MB, MEASURED** off the PR #68 build (Aug 2026) — not
 * derived, and do not re-derive it. The skill-to-URL ratio is not a constant
 * you can multiply by: directory pages saturate as the catalog grows, because
 * ~98% of skills are GitHub repos averaging ~6.8 skills each
 * (convex/freshness.ts). Two points off this branch's own non-production builds
 * show the curve: 1,000 skills gave 1,323 URLs (1.32x), 2,000 gave 2,541
 * (1.27x). It keeps falling, because later pages land mostly in orgs and repos
 * already counted — which is how 18,701 over ~16k skills (1.17x) is consistent
 * with both. `NON_PRODUCTION_PAGES` is 2, so a non-production deployment
 * reproduces the second figure.
 * An earlier version of this comment guessed "twice the skill count" and landed
 * ~60% high, which then made both the crawl-time and headroom figures wrong.
 * Re-measure from a production `[sitemap] rows=` log rather than guessing again.
 *
 * **That day came (Dec 2026).** Once the daily sync walk was fixed, the catalog
 * grew to 103,498 sitemap skills and ~123k URLs (1.19x), measured on prod, Dec
 * 7 2026. That is past the 50,000-URL limit for one file, and a file over it is
 * rejected whole. So the sitemap is now split into files served at
 * `/sitemap-<id>.xml`: file 0 holds the site's own pages, files 1+ one range
 * of source names each, and `/sitemap.xml` is an index of them
 * (src/server/sitemap-index.ts). The split points and their measured sizes
 * live on SITEMAP_FILES in src/lib/sitemap-entries.ts. Each file walks only its
 * own range, so a day's revalidations still cost one catalog walk in total. At
 * ~1.3 KB per summary row that walk is now ~135 MB of Convex reads, not the ~21
 * MB above. Raising the installs floor (Dec 26 2026, ~6,500 URLs listed) didn't
 * change that: the query filters after it reads.
 */

// 1000 rows/page holds the walk to ~16 round trips at today's catalog size.
//
// On headroom: a `skillSummaries` row bills ~1.3 KB (measured; see the header),
// so a 1000-row page reads ~1.3 MB. Against the 16 MB read budget this repo
// cites at convex/skills.ts:3022 that is ~12x — comfortable, but NOT the "two
// orders of magnitude" this comment claimed before Aug 2026, which was computed
// off a ~200 B row that had drifted 6x. Treat ~12x as the number when deciding
// whether to lower PAGE_SIZE after a SplitRecommended warning below, and note
// it shrinks as rows grow, unlike a page count.
//
// The cap is the same drain backstop the paginated Convex jobs use: enough
// pages to cover a catalog far larger than today's, so hitting it means a
// cursor stopped advancing rather than a catalog that outgrew the number.
const PAGE_SIZE = 1000;
const MAX_PAGES = maxIterForRows(CATALOG_MAX_ROWS, PAGE_SIZE);

// Two pages, not one, outside production. One page would leave cursor threading
// — `continueCursor` feeding the next `fetchQuery` — running for the first time
// in production, where a stalled cursor surfaces as a broken sitemap with
// green CI and a green non-production deploy behind it. Nothing in tests/ or
// e2e/ covers this loader (tests/sitemap-entries.test.ts covers only the pure
// builder), so a non-production deployment is the only canary there is. The
// second page costs ~1.3 MB and buys back the multi-page path; the drain-cap
// throw stays production-only, which is fine — it is a backstop, not a code
// path anyone should reach.
const NON_PRODUCTION_PAGES = 2;

// (All of this is about Convex. A D1 build reads a file's whole range in one query,
// in staging too: `catalogEntries`.)
//
// Only a production deployment drains the whole catalog. On Next, preview
// builds and local builds / e2e runs prerendered this route exactly like
// production did, and nothing ever read what they produced. At ~21 MB of
// Convex bandwidth per walk (see the header) those were ~80% of this route's
// entire cost, on both Convex deployments.
//
// A small page count rather than zero, so a non-production deployment still
// serves a real sitemap with real rows in it: the XML shape, the `lastmod`
// derivation and the directory roll-up are all reviewable, just over the
// first 2000 skills instead of all of them. An empty file would make a broken
// sitemap and a correct one look identical on every non-production URL, which
// is where anyone would go to check.
//
// This gate fails SILENTLY if `IS_PRODUCTION_DEPLOYMENT` is wrong on a
// production deployment: a truncated sitemap is still well-formed XML, so
// nothing downstream can tell. That also takes `src/lib/site-url.ts`'s
// https-origin guard down with it (same predicate, same blind spot), which is
// why both read the shared constant and the hazard is documented on it in
// src/lib/deployment-env.ts.
//
// The log in `loadSitemapRows` is the trace. Check it after any change to how
// deployments are built.

// Annotated at the call site below, not inferred: `cursor` is fed from
// `result.continueCursor` on the next iteration, and without this the checker
// sees `result` referenced in its own initializer (TS7022).
type SitemapPage = FunctionReturnType<typeof api.skills.listSitemapEntries>;

// The projection and the consumer's row type must name the same fields, and
// nothing else enforces that: every field is optional, so dropping or renaming
// one on the Convex side still assigns cleanly here and every `lastmod`
// silently disappears — the one thing this route exists to emit. The tests
// build their own rows, so they can't catch it either. Comparing the key sets
// makes it a `pnpm check` failure instead of a production non-event.
type Assert<T extends true> = T;
type SameKeys<A, B> = [keyof A] extends [keyof B]
  ? [keyof B] extends [keyof A]
    ? true
    : false
  : false;
// Named rather than inlined so the compiler error points somewhere legible;
// the declaration IS the use, hence the disable.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _RowShapeMatchesQuery = Assert<
  SameKeys<SitemapPage["page"][number], SitemapSkillRow>
>;

// One cache entry per file: each file is its own URL. `fromSource` and
// `toSource` are `undefined` at the open ends (see SITEMAP_FILES).
async function loadSitemapRows(
  fromSource: string | undefined,
  toSource: string | undefined,
  maxPages: number,
): Promise<SitemapSkillRow[]> {
  // No cache tag — the header explains why the timer is the right invalidator
  // here and a tag is not.

  const rows: SitemapSkillRow[] = [];
  let cursor: string | null = null;
  let drained = maxPages === 0;
  let pages = 0;

  for (; pages < maxPages && !drained; pages++) {
    const page = pages;
    const result: SitemapPage = await fetchQuery(
      api.skills.listSitemapEntries,
      {
        paginationOpts: { numItems: PAGE_SIZE, cursor },
        fromSource,
        toSource,
        minInstalls: SITEMAP_MIN_INSTALLS,
      },
    );
    rows.push(...result.page);
    // Convex ends a page against its own read limits rather than at `numItems`,
    // so `numItems` alone is not proof of a complete page. Its two statuses are
    // NOT interchangeable (see the doc comment on `pageStatus` in
    // convex/dist/cjs-types/server/pagination.d.ts):
    //
    //   "SplitRequired"    — the page MIGHT BE INCOMPLETE. Rows are missing and
    //                        the cursor still advances past them, which is the
    //                        same invisible truncation as the cap below.
    //   "SplitRecommended" — the page is complete; Convex is advising a smaller
    //                        one. Failing on this would break a sitemap that is
    //                        perfectly good. So: log it, and treat it as the
    //                        signal to lower PAGE_SIZE before it becomes the
    //                        other one.
    if (result.pageStatus === "SplitRequired") {
      throw new Error(
        `[sitemap] Convex returned pageStatus=SplitRequired on page ${page}; the page may be missing rows`,
      );
    }
    if (result.pageStatus === "SplitRecommended") {
      console.warn(
        `[sitemap] Convex recommends splitting page ${page} (PAGE_SIZE=${PAGE_SIZE}); the walk is still complete, but lower it before this becomes SplitRequired`,
      );
    }
    drained = result.isDone;
    cursor = result.continueCursor;
  }

  // Hitting the cap without draining is a bug ONLY in production — outside it,
  // the small-page cap is the intended stopping point (see NON_PRODUCTION_PAGES).
  //
  // Throw rather than return what we have: a short sitemap is indistinguishable
  // from a complete one, and because the response is cached, returning would
  // persist the truncation and re-serve it as authoritative, with a single
  // `console.warn` buried in the Worker logs as the only trace.
  //
  // Throwing makes the request fail with a 5xx, which src/server.ts sends as
  // `no-store`, so the failure itself is never cached. (On Next this ran at
  // build time and failed the deploy instead.)
  if (!drained && IS_PRODUCTION_DEPLOYMENT) {
    throw new Error(
      `[sitemap] stopped at the ${MAX_PAGES}-page cap with ${rows.length} rows in [${fromSource ?? ""}, ${toSource ?? ""}); refusing to cache a truncated sitemap`,
    );
  }

  // The one observable trace that the production gate resolved the way it was
  // meant to. A truncated sitemap is well-formed XML, so this line is what
  // separates "prod walked the whole catalog" from "prod quietly took the
  // preview path": expect a full page count in production's log and
  // `pages=2` (first catalog file) elsewhere. `env=` is the Vite mode the
  // Worker was built in (staging or production; development under `pnpm dev`).
  console.log(
    `[sitemap] env=${import.meta.env.MODE} range=[${fromSource ?? ""},${toSource ?? ""}) pages=${pages} rows=${rows.length}`,
  );
  return rows;
}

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
  // D1 answers a whole range in one query, so there is nothing to page through or
  // to cut short.
  if (USE_D1) {
    const rows = await listSitemapRows(
      database(),
      fromSource,
      toSource,
      SITEMAP_MIN_INSTALLS,
    );
    console.log(
      `[sitemap] d1 range=[${fromSource ?? ""},${toSource ?? ""}) rows=${rows.length}`,
    );
    return buildSitemapEntries(rows, SITE_URL, { sitePages: false });
  }
  // Outside production only the first catalog file walks, and only
  // NON_PRODUCTION_PAGES of it: enough to review the XML off production and
  // run the cursor path, without paying for the other files' reads. The other
  // files are empty there.
  const maxPages = IS_PRODUCTION_DEPLOYMENT
    ? MAX_PAGES
    : fromSource === undefined
      ? NON_PRODUCTION_PAGES
      : 0;
  const rows = await loadSitemapRows(fromSource, toSource, maxPages);
  return buildSitemapEntries(rows, SITE_URL, { sitePages: false });
}

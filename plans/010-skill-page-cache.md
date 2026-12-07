# 010 — Skill pages that rebuild only when they change

Status: PLANNED (Dec 2026). Not started.

## Goal

Cut Vercel ISR writes on skill pages. Today every skill page a visitor or
crawler opens is rebuilt and re-saved about once a day, whether or not anything
on it changed. After this change, a page is rebuilt only when something it shows
actually changed.

## Why now

- Vercel paused the project on Dec 6 after the team hit its spend limit.
  SkillBundle was $40.71 of $62.42 that cycle, and ISR writes were $22.29 of it.
  See TODO.md "Vercel spend cap hit, project paused — Dec 2026".
- The catalog grew from ~59k to ~103k live skills once the sync walk was fixed
  (Oct 22). Every one is a crawlable page.

## What blocked this before

TODO.md "Per-skill cache tags, then gate the content-chain ping" has the
history. In short:

1. **Aug 2026:** every skill page entry carries the same two global tags
   (`skill-sync`, `skill-content`), so one ping clears all of them. Gating the
   ping can't help, because on any given day at least one skill changes.
2. **Oct 2026, the real blocker:** install counts sit inside the cached page.
   Crawlers come back to a given page only every ~3-5 days, and entries live
   for a day, so nearly every crawler visit rebuilds the page anyway. Per-skill
   tags only pay off with a much longer page lifetime, and that would leave
   install counts up to a week stale, which was rejected. The way to get both
   was "load the counts live in the browser". That was judged not worth it for
   ~$8-10/mo, at a 16k-skill catalog.

The catalog is now ~6x larger and the bill is past the cap, so this plan takes
that route.

## New measurement (Dec 7 2026, prod)

There is a random sample of 374 skills from the sitemap's 103,498. Over the last
28 days, this is how often each part of the page would have changed from one day
to the next:

| Installs | Share of sample | Install count changed | Count + 7-day sparkline changed |
| -------- | --------------- | --------------------- | ------------------------------- |
| <100     | 40%             | 15% of days           | 21% of days                     |
| 100-499  | 37%             | 37%                   | 46%                             |
| 500-4999 | 21%             | 70%                   | 75%                             |
| 5000+    | 3%              | 92%                   | 92%                             |

So per-skill tags with the counts still on the page would save little. For a
100-499 skill revisited every 4 days, the page has changed since the last
visit ~90% of the time. With the counts taken off the cached page, it only
changes when its content, copies, version list or audit verdict changes. In
Oct 2026 about 665 skills a day got a real SKILL.md change, ~4% of the catalog
then.

## Design

### Part A — Take the daily numbers out of the cached page

- The skill page's install count, week gain and sparkline (`SkillRecord`, a
  client component already) and the Stats tab chart read `skills.getInsights`
  with Convex `useQuery` in the browser. The Convex client is already mounted
  app-wide (`app/ConvexClientProvider.tsx`).
- The server-rendered HTML still shows an install count, taken from the
  long-lived skill row in `loadSkill`. It can be days old. The browser replaces
  it with the live value after it loads. Crawlers index the HTML count. Reserve
  the sparkline's space so nothing shifts on the swap. Follow the "derived
  loading state, no timers" rule.
- `loadSkillSyncData` drops `insights`. It keeps `copies` and `versions`, which
  only change when the content or duplicate chains write.
- Check `generateMetadata` and the OG image for install counts. Anything there
  either moves to the long-lived value or accepts being stale.

### Part B — Per-skill tags, long lifetimes, and a publish queue

- Tag: `skill:<source>/<skillId>`. Next allows 256 characters per tag and 128
  tags per `cacheTag` call (`docs/app/api-reference/functions/cacheTag.md`).
  Check the longest real source + skillId against that.
- `loadSkill`, `loadSkillSyncData` and `loadAudits` all get the per-skill tag
  and `cacheLife("weeks")`. The weekly timer is only the fallback if a ping was
  missed.
- Audits: change detection must compare verdicts, not the provider's
  `auditedAt`. The `dequal` in `convex/audits.ts` currently counts a re-stamp
  as a change, and that's why the reverted `skill-audit` tag fired daily.
- `/api/revalidate` accepts `{ tags: string[] }`, capped at a batch size like 200. Each tag must be `skill:` plus a valid source and id. It calls
  `revalidateTag(tag, "max")` for each one, so the next visitor gets the old
  page while it rebuilds.
- Convex gets a small `pendingRevalidations` table, one row per skill key. A row
  is written in the same transaction as any change the page shows:
  - SKILL.md content or description
  - a new version
  - copies or aliases
  - an audit verdict
  - delisting
  - `curatedOwner`
  - `isGitHubOnly`

  A short cron, about every 10 minutes, drains it into batched pings and deletes
  rows only once the ping succeeds. That is the "publish owed" retry from
  August: a failed ping stays queued instead of being lost.

- Skill pages no longer listen to `skill-sync` / `skill-content`. Keep those
  tags for listing pages (Part C) until they're dealt with.

### Part C — Listing pages (org, repo, official, site, home)

These show install counts on every row, and the org page, `source-skills.ts`
and `well-known-index.ts` all use `skill-sync`. They stay on the daily tag at
first. Decide after Part E's log sample shows their share of writes. The options
are live counts on rows (same approach as Part A), or `source:<source>` /
`org:<org>` tags pinged when a member skill's content changes.

### Part D — Sitemap over the 50k limit (do first, small)

**Done (Dec 7 2026, not yet deployed).** `listSitemapEntries` returned 103,498
skills on Dec 7, ~123k URLs in all, and one sitemap file allows 50,000.
`/sitemap.xml` is now an index of seven files at `/sitemap-<id>.xml`:

- File 0 holds the site's own pages.
- Files 1-6 each hold one range of source names, 12-27k URLs each, and read
  only their own range from Convex.

For now the files list only skills with 500+ installs, plus curated ones
(`SITEMAP_MIN_INSTALLS` in `lib/sitemap-entries.ts`). Listing all ~103k before
Parts A and B land would invite Google to crawl ~75k long-tail pages at a rebuild
each. Small skills' pages stay live, linked and indexable. Set the floor to 0
once A and B are live; the files are already sized for the full catalog.
`generateSitemaps` was tried first and rejected
because it can't share `/sitemap.xml` with an index. The reasoning is at
`sitemapFileResponse` in `lib/sitemap-files.ts` (formerly `app/sitemap.ts`).

Deploy order: run `npx convex deploy` first (the query gained optional range
arguments), then the site.

### Part F — Fewer production deploys

Every production deploy starts with an empty page cache. In Oct 2026, ~85% of
ISR writes on deploy days were first visits after the deploy (TODO.md,
"Measured Oct 2026"). Today pages are rebuilt about daily anyway, so a deploy
adds little. Once Parts A and B keep unchanged pages for weeks, each deploy
becomes the largest remaining cost: every page is rebuilt once more the first
time a visitor or crawler opens it. Next 16.5's cross-deployment caching
doesn't help here, because it keeps function results, not saved pages.

- **Done (Dec 7 2026):** `scripts/vercel-ignore-build.mjs` now also skips
  builds when only `tests/`, `e2e/`, `plans/`, `reviews/`, `.github/` or the
  test-runner configs changed, as well as Markdown. `convex/` still builds,
  because the site can depend on a new Convex function.
- **Habit:** batch changes into fewer production deploys. Check things on
  preview deployments, which have their own cache.
- **Measure after A and B:** compare write counts on deploy days and no-deploy
  days in `vercel usage --breakdown daily`. If deploy days dominate, consider
  batching production deploys on a schedule.

### Part E — Measure before and after

- Before: pull `vercel logs requests -p skillbundle -e production --since 6h
--limit 10000 --json` (CLI 68+) on a normal day. Count rebuilds
  (`cacheResult` REVALIDATED / STALE / PRERENDER / MISS) by route and user agent.
  This also decides Part C, and whether a firewall rule beats code.
- After: a week of `vercel usage --breakdown daily`. Remember the cycle starts
  on the 12th.

## What Next.js 16.5 changes (installed: 16.5.0)

Little for this problem. Its cross-deployment caching applies to
`'use cache: remote'` function results, not to the saved pages behind ISR
writes. The docs bundled with 16.5.0 also still say remote entries don't carry
over to a new deploy (`use-cache-remote.md`, "Persistence across deploys"). At
most it could cut Convex reads after deploys, once loaders move to
`'use cache: remote'`. That's a separate, later change. SkillBundle had no
deploys during the Nov-Dec spike, so deploys weren't the cause.

## Order

1. Part E "before" sample (no code).
2. Part D sitemap split.
3. Parts A + B together. A alone still leaves daily expiry from
   `cacheLife("days")` and the global content ping. B alone saves little,
   because the counts change most days.
4. Part C, based on the sample.
5. Set `SITEMAP_MIN_INSTALLS` to 0 and watch a week of `vercel usage`.

## Risks

- **The number visibly changes after load** on pages whose HTML count is stale.
  It's small, but it was the Oct objection.
- **Convex reads per real page view.** One `getInsights` per view, from browsers
  that run JavaScript. Most crawlers don't.
- **A missed publisher shows stale content for up to a week.** Every writer of a
  page-visible field must enqueue. Add a test that lists them, as
  `lib/skill-cache.ts` already does in prose.
- **Deploys still reset every saved page.** See Part F.

## Expected effect

Skill-page writes drop from roughly every crawler visit to visits after a real
change. That's an estimated 70-85%, assuming ~4-5% of skills change per day and
a 3-5 day crawler revisit. Treat the estimate as unverified until Part E's
"after" measurement.

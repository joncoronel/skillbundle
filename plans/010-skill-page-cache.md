# 010 — Skill pages that rebuild only when they change

Status: Parts A, B, D and the build-skip half of F built on
`voyage-code-4-and-ai-floor` (Dec 7 2026), not deployed. C is not started.
E has a first "before" sample; the "after" comparison waits for a deploy.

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

**Built (Dec 7 2026) as a browser fetch behind a skeleton.**
`hooks/use-live-insights.ts` subscribes to `getInsights` through the app's
TanStack Query + Convex client. The record card (`components/skill-record.tsx`)
and the Stats tab (`components/skill-stats-live.tsx`) show a skeleton until
it answers, never a guessed or stale count. The record card asks for only the
latest 30 snapshots (`getInsights`'s `limit`); the Stats tab gets 90 days.
The page's loading skeleton reuses the card's installs skeleton, so the two
are the same element. `gcTime` is 30 minutes, so going back to a skill within
that window shows the numbers at once with no new query (Convex data is never
stale, so `staleTime` doesn't apply); a hard reload fetches again. The
JSON-LD and meta description use the cached row's count. The Copies tab
loads its whole ranked list in the browser too.
`loadSkillRelations` no longer holds `insights`.

How it got here, the same day:

1. A browser fetch that showed the cached count first and then rolled to the
   live one. Dropped: it showed a number that wasn't true for a moment.
2. A Partial Prerendering request-time hole (`connection()` + `fetchQuery`,
   the promise read with `use()` in `<Suspense>`). Built and verified on a
   production build: shell in 5 ms, numbers streamed ~100 ms later in the same
   response. Dropped on cost. It runs a Vercel function on every request,
   crawlers included, and streams the page's ~70 KB tail from the function
   each time. Next also renders the WHOLE page at request time for its
   "HTML-limited" bots (Bingbot, Applebot, DuckDuckBot, facebookexternalhit,
   Yandex, Baidu, the "-Google" crawlers; `HTML_LIMITED_BOT_UA_RE` in
   next/dist/shared/lib/router/utils/html-bots.js), about 10% of page
   requests in the Dec 7 sample. Estimated from the Nov-Dec bill's unit
   prices: $5-9 per million ordinary requests and ~$25 per million for those
   bots, so $4-13 a month at 0.5-1.2M skill page requests. That is a large
   share of the ~$25-30 a month this plan saves.
3. This version: no extra Vercel cost, and crawlers that don't run
   JavaScript cost nothing. The price is a skeleton that stays up for roughly
   0.5-1.5 s on a first landing (JS load, hydration, websocket, query), and
   crawlers see no count except in the meta description.

Original design notes:

- The skill page's install count, week gain and sparkline (`SkillRecord`, a
  client component already) and the Stats tab chart read `skills.getInsights`
  with Convex `useQuery` in the browser. The Convex client is already mounted
  app-wide (`app/ConvexClientProvider.tsx`).
- The server-rendered HTML still shows an install count, taken from the
  long-lived skill row in `loadSkill`. It can be days old. The browser replaces
  it with the live value after it loads. Crawlers index the HTML count. Reserve
  the sparkline's space so nothing shifts on the swap. Follow the "derived
  loading state, no timers" rule.
- `loadSkillRelations` drops `insights`. It keeps `copies` and `versions`, which
  only change when the content or duplicate chains write.
- Check `generateMetadata` and the OG image for install counts. Anything there
  either moves to the long-lived value or accepts being stale.

### Part B — Per-skill tags, long lifetimes, and a publish queue

**Built (Dec 7 2026).** Differences from the design below:

- The tag is `skill:<source>/<skillId>`, hashed past 256 characters
  (`lib/cache-tags.ts`). The catalog-wide `skill-content` tag is gone.
  `skill-sync` stays, for listing pages only.
- Queue writers (`queueSkillPage` calls): `upsertSkillsBatch` (name,
  GitHub-only adoption, relisting, new or recreated rows), `updateDescription`
  and `updateSkillFromDetail` (new content, or a cleared fetch error),
  `markContentFetchFailed` and `markDetailFetchFailed` (error flag flips),
  `seedAddedSkillContent`, `delistSkillsBatch`, the curated stamp and clear,
  the version archive, and `writeAuditResult` (verdict changes only, ignoring
  `auditedAt`).
- Copies (aliases and forks) are not queued: they refresh on the weekly timer,
  like their weekly source chain. The Copies tab's ranked list loads in the
  browser behind skeleton rows (`components/skill-copies-live.tsx`), because
  its counts decide the order and a week-old ranking can name the wrong copy.
- `/api/revalidate` uses `{ expire: 0 }` for skill pages, not `"max"`, so a
  newly added skill doesn't serve its cached 404 once more. The add paths
  drain the queue straight away rather than waiting for the cron.
- Tests: `tests/page-revalidation.test.ts`, `tests/cache-tags.test.ts`,
  `tests/revalidate-route.test.ts`.
- Vercel's docs list no per-tag charge for clearing tags. Not confirmed on
  the bill yet.

Deploy order: `npx convex deploy` first, then the site. In between, the old
site rejects the new `{ tags }` batches, so the queue keeps them and retries
every 10 minutes until the new site is live. Meanwhile the old site's skill
pages are still on the daily `skill-sync` tag, so nothing goes stale. The
other order would leave the new site's skill pages uncleared until Convex
caught up.

- Tag: `skill:<source>/<skillId>`. Next allows 256 characters per tag and 128
  tags per `cacheTag` call (`docs/app/api-reference/functions/cacheTag.md`).
  Check the longest real source + skillId against that.
- `loadSkill`, `loadSkillRelations` and `loadAudits` all get the per-skill tag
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

At first the files listed only skills with 500+ installs, plus curated ones
(`SITEMAP_MIN_INSTALLS` in `src/lib/sitemap-entries.ts`). Listing all ~103k before
Parts A and B land would invite Google to crawl ~75k long-tail pages at a rebuild
each. The plan was to set the floor to 0 once A and B were live. **Dropped Dec 26
2026:** the floor went up to 5,000 instead, with no exception for curated
skills, to cut bot traffic. The files are still sized for the full catalog.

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

**First "before" sample, Dec 7 2026, 08:07-09:08 UTC** (the first hour after
unpausing, so treat it as rough): 1,360 requests, 940 of them pages, 242 page
rebuilds (~5.8k/day if the hour is typical).

- **By route:** skill Overviews were 192 of 242 (79%). Skill tabs were 13 and
  OG images 5. Repo and org pages were 3, so Part C is low priority.
- **Why they rebuilt:** 197 were REVALIDATED: the morning sync at 06:00 UTC
  had just cleared every skill page. That is exactly what Parts A and B
  remove.
- **By agent:** Claude-SearchBot was 60 (25%) despite robots.txt's one-a-minute
  crawl delay (102 requests in the hour). The rest is a spread of desktop
  Chrome user agents (versions 101-158), US 161 and CN 59. That looks like
  scrapers, not people. The firewall challenged 139 requests and denied 32.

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
5. ~~Set `SITEMAP_MIN_INSTALLS` to 0 and watch a week of `vercel usage`.~~
   Dropped Dec 26 2026: it was raised to 5,000 instead, to cut bot traffic.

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

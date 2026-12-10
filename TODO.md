# TODO

A running list of things to build, ideas, and parked decisions — so they don't get
lost in chat. Not a committed roadmap; a scratchpad. Move items to a "Done" note or
delete them when shipped. Newest thinking near the top.

## Embedding model: voyage-4-lite (Oct 2026)

Prod was moved to voyage-code-4 on Oct 21 (code-3's free tokens had run out),
and it made repo matching much worse. A bake-off on 1,600 prod skills chose
voyage-4-lite instead; the numbers are in the header of
`convex/lib/embeddings.ts`.

The prod re-embed is done (Dec 2026: 27,926 skills with vectors). The one-shot
that ran it, `convex/embeddingModelRepair.ts`, was deleted after commit
`f0a73cf`; restore it from there to re-embed again.

Dev was skipped (no crons; it still holds code-3 vectors from July), so local
repo matching returns nonsense. To fix it, restore the repair from `f0a73cf`
and run `npx convex run embeddingModelRepair:run` against dev.

**Watch voyage-4-lite's free tokens.** 130M of 200M were used by Dec 6, well
past the ~50M the re-embed was estimated at. Check how fast the daily embedding
chain is spending the rest before it starts costing money.

### Still open

- **Spot-check real repo matches after the re-embed.** The bake-off used three
  hand-written fingerprints. Real ones also carry topics and a README excerpt.
  Run a few real repos through the matcher once the re-embed is done.
- **Watch the catalog grow to the full leaderboard.** `syncSkills` was quietly
  stopping partway most days (see docs/skill-lifecycle.md "The sync walk"),
  which is why prod held ~60k of the leaderboard's ~93k rows. Now that the walk
  finishes, the ~33k missing long-tail skills (47–78 installs) will be inserted.
  The AI floor keeps them out of Voyage and Jev, but they add sync writes,
  snapshots, content fetches and Typesense documents. If that cost matters,
  decide whether the sync should stop at an installs floor (that needs
  `reconcileUnseenSkills` to skip below-floor rows, or its 3,000-row gate trips).
- **Cheaper daily writes.** Every sync inserts an install snapshot and rewrites
  the summary (`lastSeenInApi`) for every skill, changed or not. Snapshot only on
  an installs change (the charts would carry values forward), and stamp
  `lastSeenInApi` only when the stored one is a day or more old.

## Launch checklist — Sep 2026

What is left before a public launch. Shipped items are deleted from this list,
not ticked, so what remains here is what remains to do.

### Blocking

- ~~Move Clerk to a production instance.~~ **Already done** — verified Sep 2026
  against the live site: `/sign-in` loads `clerk.skillbundle.dev` and ships a
  `pk_live_` key, so the production instance, its DNS, and its own OAuth
  credentials all exist. `.env.local` holding `pk_test_` describes the dev
  machine only and is not evidence about production. Left here as a note
  because it was briefly written up as a blocker on exactly that bad inference.
  Google and GitHub sign-in were confirmed working on production (Sep 2026),
  so the OAuth apps are correctly configured.
- ~~Polar go-live.~~ **Done** — ID verification approved, and the environment
  switch verified end to end (Sep 2026), not just assumed:
  `npx convex env list --prod` shows `POLAR_SERVER=production`, a `polar_`
  organization token and webhook secret, and both production product ids; and
  the LIVE site's JS bundle inlines those same two ids, which is what proves
  the `NEXT_PUBLIC_` mirrors on Vercel match Convex. All four locations in
  `docs/polar-launch-checklist.md` §3 therefore agree.
  A real checkout was completed with a 100% discount code (Sep 2026), so the
  full path is proven: hosted checkout, `subscription.created` webhook, and the
  plan flipping to pro.

- ~~Forgot password.~~ **Shipped** — `/sign-in/reset`
  (`src/components/auth/reset-password-form.tsx`), entered from a "Forgot?" link
  beside the sign-in password label. Verified end to end against a Clerk test
  account: reset the password, then signed in with the new one.

### Should do before announcing

- ~~Verify the analytics events fire in production.~~ **Done** — `screen_view`
  and a real `repo_match_run` both returned 200 from `/api/op/track` on the live
  site.
  One trap found doing it, worth keeping: the SDK script was blocked by an
  ordinary ad-blocker at `/api/op/op1.js`, because blocklists match the FILENAME
  and `op1.js` is OpenPanel's well-known one. Proxying through our own domain
  defeats the host rule, not the path rule. A blocked script means `window.op`
  never exists, so every later `track()` is a silent no-op and NOTHING is
  recorded, not even screen views. It now serves from `/api/op/s`. Do not put
  `op1.js` back in a URL, and test analytics in a browser that has a blocker,
  because a clean browser cannot see this class of bug.
- **Two funnel gaps to know about.** OAuth sign-ups and sign-ins are NOT counted
  (`AuthenticateWithRedirectCallback` exposes no success hook), so read
  `signup_completed` as "password signups" and check the real total in Clerk.
  And `checkout_started` is intent, not revenue — compare it against Polar's
  `subscription.created` to get abandonment.
- **Search Console: done. Bing: still to do.** The property is verified and
  `sitemap.xml` submitted, reporting ~18.6k discovered pages (Sep 2026). Bing is
  a one-step "Import from Google Search Console" at bing.com/webmasters, which
  copies both the verification and the sitemap.
  Reading the reports later: "Discovered/Crawled - currently not indexed" in
  bulk is expected at this catalog size and is not a defect. The number worth
  watching is **Soft 404**. The catalog routes answer 200 with not-found content
  by design (see `lib/soft-404.ts`), and carry `noindex, nofollow` so they should
  be excluded cleanly. Soft 404s climbing into the hundreds means the sitemap is
  advertising URLs that no longer resolve.

- **Moderation: correctly scoped down, Sep 2026.** SkillBundle hosts nothing.
  It indexes metadata, and `npx skills add owner/repo` installs from GitHub, not
  from us — so for anything synced from skills.sh, moderation is theirs and the
  install path never touches our infrastructure. The ONLY user-injected surface
  is a GitHub-only add (`convex/githubOnly.ts`): a skill that is not on
  skills.sh at all, so nobody else has looked at it. The risk is not that we
  serve malware, it is that we lend a malicious repo the credibility of
  appearing in a catalog.
  That is already bounded: the add must resolve to a real public repo with a
  real SKILL.md, GitHub-only rows are excluded from the leaderboards, every row
  carries an immutable `addedBy`, and terms §5 disclaims the catalog. One gap
  worth knowing: the free cap is 3 GitHub-only adds but **Pro is unlimited**, so
  the cheap version of this attack costs $5.
  Not building a queue before launch. What is genuinely missing is not a report
  button, it is a REMOVAL path — there is no admin mutation to pull a skill, so
  today it is a hand-run `npx convex run` or a dashboard edit. That is fine for
  the first bad row and bad at the tenth.
- **Backups: turn on WEEKLY, not daily.** Settled against the docs, Sep 2026:
  "Backups uses database bandwidth to read all documents." So a backup costs
  one full read of the database — 4.85 GB today — against the same Database I/O
  line the app already spends. Measured that month: 15.84 GB used of 50 GB
  included, 15 days into a 31-day cycle, projecting ~33 GB. On top of that:
  daily backups add ~145 GB/cycle (3.5x over the plan), weekly add ~21 GB
  (~54 GB total, just over), a one-off adds ~4.85 GB (fits).
  Retention is not the constraint — backups bill like file storage and that
  line is at 240 MB of 100 GB. Including file storage in the backup adds only
  ~240 MB per run. The database read is the entire cost and cannot be avoided.
  Revisit the frequency when the database grows, since the per-backup cost is
  simply its size.

- **Cron database bandwidth is the real budget risk, not backups.** With ZERO
  users the deployment projects ~65% of its 50 GB Database I/O allowance, and
  the breakdown is almost entirely scheduled work. Investigated Sep 2026; two
  concrete causes found, neither fixed yet.

  **(a) The hourly leaderboard jobs patched the wrong table — FIXED.**
  `applyTrending` and `applyHot` (both hourly) mirrored every stamp and clear
  onto the ~10 KB `skills` row as well as the ~1.3 KB `skillSummaries` row.
  Convex bills a patch against the whole document, so two small numbers cost
  ~8x the bytes of the write that mattered, 24 times a day. Five mirror-writes
  removed across the two jobs plus `clearStaleHotFieldsBatch`; the header in
  `convex/leaderboards.ts` carries the argument. Confirmed first that no read
  of those five fields from a `skills` row exists anywhere in `convex/`,
  `lib/`, `app/` or `components/` — both leaderboard indices are on
  `skillSummaries`.
  Still open, and NOT done: the frequency question. Hourly may simply be more
  often than trending moves; every 3-6h would cut it further. That is a
  freshness call, not a correctness one.

  **(b) `devStats.recalculateStats` ran on every sync, for an admin-only page — FIXED.**
  It full-scans `skillSummaries` (~16k rows, paginated 500 at a time) to compute
  eight counters and writes one `syncStats` row. `syncStats` is read by exactly
  ONE consumer: `app/(main)/dev/dev-dashboard-content.tsx`. So the daily sync
  spends bandwidth keeping an admin dashboard warm.
  It is NOT scheduled from `crons.ts` — it is chained off the sync in
  `skills.ts:2490` (detail fetch) and `skills.ts:1656` (content backfill), which
  is why grepping `crons.ts` for it finds nothing. An earlier note here claimed
  it was admin-triggered only; that was wrong.
  Both automatic `runAfter(..., recalculateStats)` calls are gone; it now runs
  only from `devStats.triggerRecalculateStats` on `/dev`. Because the numbers
  can now age, `/dev` shows "Counts as of X ago" and flags them stale after 48h
  (`StatsFreshness` in `dev-dashboard-content.tsx`).

- ~~Uptime monitoring.~~ **Done** — Better Stack, two monitors: skillbundle.dev
  on a keyword check (`Find the right skills`, so a 200 serving a broken page still
  alerts), and the production Convex deployment on plain availability.
  The second one exists because of a trap worth remembering: monitoring one of
  OUR pages does NOT detect a Convex outage. Catalog routes are `cacheLife
("days")` and `("weeks")`, so they keep serving cached HTML with real content
  and return 200 for days into a backend outage. Only hitting Convex directly
  fails when Convex does.
  The keyword is current hero copy. Reword the homepage headline and the monitor
  starts paging about an outage that is not one. It was `Pick skills` until the
  Sep 2026 headline change (PR #97): switch it to `Find the right skills` in
  Better Stack when that deploys.

### PageSpeed Insights findings: measured, three rejected — Sep 2026

Run against the live home page. Each was tested, not reasoned about.

- **Render-blocking CSS (~390 ms, 7 files).** `experimental.inlineCss` was built
  and measured: home page HTML went from **34.7 KB compressed / 310 KB raw** to
  **201.9 KB / 1.5 MB**, a 5.8x increase compressed, because the stylesheet is
  embedded per streamed boundary rather than once. Trading 390 ms of CSS
  requests for 167 KB of extra HTML on every load is the wrong direction, and it
  would hurt LCP rather than help it. Rejected.
  `experimental.cssChunking` is already at its default `true`, which merges; the
  Turbopack alternative `graph` trades FEWER bytes for MORE requests, which is
  backwards here.
  The real number underneath is the main stylesheet: **381 KB raw, 52.6 KB
  compressed**, from Tailwind plus the design system. Shrinking that is a real
  project (auditing generated utilities), not a config flag.

- **Legacy JavaScript (~15 KB polyfills).** Not fixable from userland. The chunk
  is Next's own polyfill bundle (`String.prototype.trimStart`, `Object.hasOwn`,
  `Symbol.description`, ...), emitted by Turbopack and loaded `async` with NO
  `noModule`, so every modern browser downloads it. Adding a `browserslist` to
  `package.json` changed the total build output by **0 bytes** — measured twice,
  with and without. Reverted rather than left as config that does nothing.
  Worth noting the app's real floor is set by CSS, not JS: the shipped
  stylesheet uses `@property` (127x), `color-mix()` (367x) and `:has()` (162x),
  so Chrome 111+ / Firefox 128+ / Safari 16.4+ already. Those polyfills serve
  browsers that cannot render the site anyway.

- **Cache lifetime on `/api/op/s` (1 day).** Deliberate, keep it. OpenPanel
  version-stamps a script URL only when it ends in `.js`
  (`dist/index.js`: ``endsWith(".js")?`${t}?v=1.5.1`:t``), and ours does not, by
  design, because `op1.js` is the string ad-blockers match. With no version in
  the URL, a long `max-age` pins every visitor to whatever SDK build they first
  received. The audit values the change at 2 KB; a stale analytics SDK forever
  is not worth 2 KB.

- **Unused JavaScript (~206 KB).** The largest single item is Clerk at 78 KB
  transferred, 58.7 KB unused, which is a vendor bundle we do not control. The
  rest is spread across app chunks. Not actioned; revisit only if a real user
  complains about load time.

### Server-only protection: done, after a Vite upgrade (Dec 2026)

Resolved Dec 9 2026; kept as a record. Fourteen `lib/` files carry TanStack
Start's `import "@tanstack/react-start/server-only"` (Next's
`import "server-only"` had been a no-op shim on Start), so a production
build fails if browser code ever imports one:
`category-blurb`, `category-counts`, `category-skills`, `og/fonts`,
`og/images`, `og/templates`, `shared-secret`, `signed-out-repo-match`,
`sitemap-files`, `skill-cache`, `source-skills`, `typesense-required`,
`visitor-key`, `well-known-index`.

- **On Vite 8.0.11 (rolldown 1.0.0-rc.18) the marker crashed the build**
  instead of reporting: `src/lib/site-url.ts` alone grew it to 20 GB, and it
  took an agent session down. Vite 8.4.2 (rolldown 1.4.0) reports the same
  case in seconds as "Import denied in client environment", with the import
  chain. Don't downgrade Vite below that.
- **Not marked, on purpose:** `src/lib/site-url.ts` and `src/lib/structured-data.ts`
  are browser code (route `head()` and the home page's JSON-LD). Both hold
  nothing secret.
- **`src/lib/skill-cache.ts` was split:** its pure helpers (`copyCount`,
  `hasSkillCopies`, `SKILL_VERSION_LIMIT`) moved to `src/lib/skill-copies.ts`
  for the browser, leaving the server loaders marked.
- Adding a marker: add it, run `pnpm build:staging`; a denial names the
  importer chain.

### Worker CPU per request: mostly loading the code (Dec 2026)

Measured Dec 9 2026 with `wrangler tail skillbundle-production --format json`
(52 live requests): median 401 ms CPU. Most of it is a fixed cost: a request
that lands on a fresh isolate first loads the server bundle (`router-*.mjs`,
imported lazily by the entry), and with thin traffic most requests do. The
same skill pages cost 22 to 50 ms on a warm isolate and 450 ms or more on a
cold one; even `/favicon.ico` was 162 ms. A local profile
(`wrangler check startup` on a copy of the build that imports the router
eagerly) put about 104 of 179 ms in compiling the code, so the cost scales
with bundle size.

Done: the share-image routes (`src/routes/(og)/`) load Satori, resvg and the
fonts with `await import()`, which took the bundle from 7.0 to 5.0 MB and a
cold local request from about 185 to 155 ms.

Cost is small either way: Workers Paid includes 30M CPU-ms a month and an
extra million is $0.02, so 1M uncached loads at 400 ms is about $8. The gain
from more work is a faster uncached page, not money. Open options:

1. Load rarely visited pages' components on demand on the server (dashboard,
   settings, auth, `/dev`, compare, pricing), e.g. `lazyRouteComponent`.
   TanStack's auto code splitting applies to the browser build only, so every
   page's code is in the one server chunk. Guess: another 10 to 20%.
2. Skill pages cost about 170 ms more than the floor when cold. Likely shiki:
   each language's grammar is its own large chunk (`cpp` 838 KB,
   `emacs-lisp` 793 KB). Profile one cold skill page before changing anything.

### Branch testing and previews; dev Convex has a stale catalog (Dec 2026)

**Decided Dec 9 2026: no automatic branch previews for now.** Branches are
tested locally (`pnpm start:dev`, dev Convex, `npx convex dev` pushing
function changes); only the production Worker builds from GitHub, and only
its production branch. For an occasional look at new code on live data:
`wrangler versions upload`, open its version URL, then
`wrangler versions deploy` (or don't). Its limits: signed out only (the
version URL is on workers.dev, where production Clerk doesn't work), no new
Convex functions (production has them only after `npx convex deploy`), and
anything it writes is real.

If a per-branch link becomes useful (phone, sharing, a link on each PR):
connect the **staging** Worker (`skillbundle`) to Workers Builds with
preview builds on, `pnpm start:build:staging`, the dev `VITE_` values as
its build variables, and Turnstile's always-pass test key (preview
hostnames aren't on the real widget's list). Never previews from the
production Worker: they would write real data, run branch code against
production's older Convex functions, and fail sign-in off skillbundle.dev.
For fully separate backends per branch, Convex has preview deployments.

The catch: the sync crons run only in production (`CRONS_ENABLED`), so dev
Convex's catalog is a snapshot. Measured Dec 9 2026: newest dev skill added
Jul 27 2026, latest dev install snapshot Aug 23 2026; production has both
from that day. Fine for layout, components, search behaviour, bundles and
sign-in; wrong for anything about current data (new skills, trending,
install charts, a specific recent skill).

**Decided Dec 9 2026: no refresh, the dev catalog stays as it is.** Considered
and dropped: a script copying the catalog tables (never `users`, `bundles`
or subscriptions) from production into dev with Convex's export and import,
then resyncing dev's Typesense collection. Too much data for what it buys:
`skills` alone is about 1 GB (about 100k rows at about 10 KB), plus the
version archive's files, and Convex's export can't filter, so even a slim
copy downloads everything first. Turning the sync crons on in dev was
rejected too (it doubles the sync's Convex, GitHub, skills.sh and Jev
costs). Local testing on the stale catalog is good enough for most branch
work; for current data, the version upload above covers the signed-out
case.

### Paused again Dec 7 2026: one headless scraper on skill tabs

Vercel paused the project at 23:18 UTC Dec 7, ~12h after PR #107 deployed.
In the last 15 minutes of logs (10,000 requests; `vercel logs requests` keeps a
few hours), one client sending the exact UA `Mozilla/5.0 (Windows NT 10.0;
Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0
Safari/537.36` caused 336 of 420 page builds. It came from US data centers
(edge regions iad1/cle1), loaded CSS (a headless browser), ignored robots.txt
on the History/Stats/Security tabs, and passed Bot Protection. The deploy had
emptied the page cache, so every page it opened was a first build. Per-skill
caching can't help against a crawler that opens each URL once; only blocking
does.

Added Dec 8 2026 (firewall custom rules, live):

- **Block Chrome 145 skill scraper**: deny on that exact UA.
- **Rate limit skill tabs**: 60 requests / 60s per IP on
  `^/[^/]+/[^/]+/[^/]+/(history|stats|security|copies)$`.

Rejected: challenging every tab request. It breaks tab preloading for real
visitors and a headless browser can likely pass a JavaScript challenge.

### Vercel spend cap hit, project paused — Dec 2026

Vercel paused the project (`live: false`) on **Dec 6 04:52 UTC** after the
team hit its spend limit. Team usage for the cycle from Nov 12 was $62.42 ($42.42
due), and skillbundle was $40.71 of it. ISR Writes were $22.29, then Fast Origin
Transfer $6.93 and Fluid Active CPU $6.91. The other 21 projects come to about
$4 between them.

ISR Writes per day, from `vercel usage --breakdown daily`:

| Period       | ISR Writes/day | Total/day |
| ------------ | -------------- | --------- |
| Oct 15–27    | ~$0.20         | ~$1.15    |
| Nov 2–26     | ~$0.45–1.00    | ~$1.4–2.5 |
| Nov 27–Dec 5 | ~$1.1–2.8      | ~$2.2–5.4 |

**Not deploys.** No production deploy of skillbundle happened between Oct 20
and the pause, so a cache reset on deploy can't explain the growth. Next 16.3.4
still drops `'use cache'` entries on every deploy (`use-cache.md`, "Cache keys").

**Likely cause, not measured.** The daily sync was fixed on Oct 22 (see "The sync
walk" in docs/skill-lifecycle.md), and the live catalog grew from ~59k to
~103k skills. Each one is a page, and `skill-sync` invalidates all of them every
morning. So each crawler hit on a skill page is an ISR write, and the count
grows with the number of pages crawlers can reach. `listSitemapEntries` has no
installs floor, so the sitemap probably lists over 100k URLs now, which is past
the 50,000 per-file limit.

Request logs only go back a day and the project was already paused, so no log
sample was possible. The first thing to do after unpausing is to sample a day
of logs (bot / path / `cache` mix), as in the Oct measurement below.

**Plan written:** `plans/010-skill-page-cache.md` (live install counts in the
browser, per-skill tags, a publish queue, and a sitemap split). Measured Dec 7
2026: the sitemap lists 103,498 skills, past the 50k per-file limit.

Options, roughly by impact:

1. ~~**Sitemap floor.**~~ **Done Dec 7 2026, not yet deployed.** The sitemap is
   split into files, with an index at `/sitemap.xml`. It lists only 500+ install
   and curated skills (`SITEMAP_MIN_INSTALLS`) until plan 010 lands. Nothing is
   noindexed. See plan 010 Part D.
2. ~~**Per-skill cache tags.**~~ **Built Dec 7 2026, not yet deployed** (plan
   010 Parts A and B). Install counts load live in the browser, so the daily
   sync no longer rebuilds skill pages at all.
3. **Firewall / robots** for whichever bots the log sample shows.
4. Raise the spend limit, or accept the cost, if the traffic turns out to be
   real search crawl worth paying for.

### Vercel cost spike: measured, mostly crawl — Sep 2026

The bill went from ~$0.60/day to **$6.01 on Sep 10** and $3.61 on Sep 11. Not a
regression: `sitemap.xml` was submitted to Search Console on **Sep 10 02:15 UTC**
(~18.6k URLs) and crawlers started walking the catalog. Every request-driven line
item rose 10-30x on that one day, and it is already decaying.

Billed split for Sep 1-12 from `vercel usage`. These sum to the amount due; the
Pro seat ($7.10) and Build CPU ($0.27) bill at $0.

| Line                     | Billed | Share |
| ------------------------ | ------ | ----- |
| ISR Writes               | $4.44  | 59%   |
| Drains Volume            | $1.30  | 17%   |
| Fluid Active CPU         | $0.54  | 7%    |
| Fast Origin Transfer     | $0.45  | 6%    |
| Fluid Provisioned Memory | $0.34  | 4%    |
| Function Invocations     | $0.24  | 3%    |
| ISR Reads                | $0.23  | 3%    |

Drains Volume is already fixed (the log drain was removed). What the code
contributed everywhere else was MULTIPLIERS, not traffic: `<Link>` prefetch fans
one page view out across every link in the DOM, and the Clerk proxy ran before
the CDN so even a `cache=HIT` paid a JWT verification. Shipped on `optimize`: the
matcher is now an allowlist (574k middleware invocations/day, a projected ~102k after; replace with the measured figure), footer
links stopped prefetching, and skill OG cards derive from the URL so the PNG
caches for a year instead of a day. Merge order: deploy this branch to Vercel BEFORE running `npx convex deploy`, because the production site it replaces still calls the `getInstallCount` query this branch deletes.

**Sep 18 re-measure, and two fixes shipped.** The billing cycle runs from the
12th to the 12th, so pass `--from` to `vercel usage` (its default is the
calendar month). The cycle starting Sep 12 had used ~$15 of the $20 credit by
Sep 18, with ISR Writes ($6.51) still the largest line. On the no-deploy days
after the crawl (Sep 14-17) usage ran ~$1.23/day at list price, a pace that runs
through the credit early in the cycle. A sample of 1,150 unique production requests (hourly 10-minute windows;
`vercel logs --json` repeats rows past ~100, so dedupe by `id`) showed about half
of page requests writing (`PRERENDER` / `REVALIDATED` / `STALE`), and ~60% of
those writes were skill tabs. Shipped:

1. `app/robots.ts` disallows the four skill tabs (`/*/*/*/<tab>$`,
   depth-anchored because some skills are named `security`). Tabs were never in
   the sitemap; crawlers reached them through the tab strip.
2. `vercel.json` + `scripts/vercel-ignore-build.mjs`: Ignored Build Step skips a
   deploy when only `*.md` changed since the last successful deploy.

Measure with a week of `vercel usage --breakdown daily` before the next change.
Google can take days to re-read robots.txt, so do not judge fix 1 on day one.
Observability Plus is off, so per-route writes are not queryable; sample logs.

Remaining:

- **Skill tab prefetch — the 59% line, and the one real decision here.** Each
  skill page renders its four tab routes as `<Link>`s, so a single crawler hit on
  a skill writes four ISR entries instead of one, across ~16k skills. One prop
  fixes it. The cost is real and is why it is not already done: in App Router
  `prefetch={false}` disables hover prefetch TOO, so tab switches stop being
  instant, which cuts against what `e2e/instant-navigation.spec.ts` exists to
  protect. Deliberately parked rather than forgotten — three changes shipped with
  none of their effect measured yet, and the crawl baseline is still falling, so
  the branch needs a clean read before a fourth change muddies attribution.
  Decide on a week of post-merge `vercel usage --breakdown daily`.
  Worth doing regardless of how the deploy question below comes out. Writes are
  billed per write, not per lifetime, so a cache that resets on deploy makes the
  prefetched tabs get rebuilt and re-saved after EVERY deploy, whereas without
  prefetch a tab is only built when someone opens it. Frequent resets make this
  fix worth more, not less. Sep 18: the robots.txt rule now keeps well-behaved
  crawlers from fetching the tab URLs directly. What is left for this prop is the
  prefetch traffic from real browsers (and any JS-rendering crawler). Check how
  far tab writes fell before deciding it.

- **Crawler shaping — the tab half is done (Sep 18, above); the OG half is
  blocked on a fresh measurement, not on a decision.**
  `app/robots.ts` already blocks Amazonbot and SemrushBot on exactly this
  reasoning, but its numbers are from 2026-08-12, BEFORE the sitemap went in, so
  they no longer describe the traffic. Its closing note already prescribes the
  fix: per-user-agent throttling on the OG routes rather than a blanket disallow,
  which would break link previews. Re-measure per-agent volume first. Note that
  Vercel log retention is 24h, so this has to be taken live.

- **Does a deploy invalidate the route cache?** Unresolved, and it bounds what
  the OG change above is worth: a year-long `s-maxage` buys little if every
  deploy hands crawlers a cold catalog, and we deploy several times a day. Cheap
  to answer — after the next deploy, curl an OG URL that was cached beforehand
  and check whether it comes back `MISS`.
  If it does, stop deploying commits that change nothing a visitor sees. Of the
  11 production deploys on Sep 9-11, three were `TODO.md` or comment-only
  (`c4ada18`, `b524395`, `63ed877`), and each one would have thrown away every
  saved page for no visible change. The Markdown-only half of that is now
  handled by the Ignored Build Step (Sep 18, above); comment-only code commits
  still deploy, by design, since telling them apart safely is not worth it. The
  OG `MISS` question itself is still open.

### Search: the indexing gap, measured — Sep 2026

First read of Search Console with real data in it (19 Sep 2026, covering the
period since the sitemap was submitted on 10 Sep). The headline is not the one
the crawl-cost section above would lead you to expect, so record the numbers
before anyone re-derives them:

| Metric                                        | Value                       |
| --------------------------------------------- | --------------------------- |
| Indexed                                       | 5,980                       |
| Not indexed                                   | 14,400                      |
| └ Discovered - currently not indexed          | 13,556                      |
| └ Crawled - currently not indexed             | 793                         |
| └ Duplicate, Google chose different canonical | 2                           |
| Sitemap discovered pages                      | 18,938                      |
| Crawl requests (9-18 Sep)                     | 1.16M, 98% OK, 121ms avg    |
| └ by file type                                | 89% "Other", 5% HTML, 4% JS |
| └ by purpose                                  | 94% Refresh, 6% Discovery   |
| Clicks / impressions (3mo)                    | 11 / 2,870                  |
| Average position                              | 33.3                        |
| Average CTR                                   | 0.4%                        |
| Pages with any impression                     | 812 (of 5,980 indexed)      |

**The crawl budget was never the constraint; what it was spent on was.** 89%
"Other file type" is `text/x-component` — Next's RSC prefetch payloads, fetched
as `?_rsc=<hash>` by `<Link>` when Googlebot renders a page with JS. A single
Lighthouse run of the HOME page fires five. So roughly a million requests went
to payloads that can never be a search result, while 13,556 real URLs sat at
"Discovered - currently not indexed" — a state that means Google knows the URL
and has never fetched it. `app/robots.ts` now disallows `/*_rsc=`; that comment
carries the full argument for why it is safe.

This is the same mechanism the "Skill tab prefetch" item above is about, seen
from the crawler's side rather than the bill's, and it is evidence FOR that
change: a JS-rendering crawler was the hypothetical that item hedged on, and it
turns out to be 89% of Googlebot's traffic here.

**Do not judge any of this before mid-October.** Google re-reads robots.txt on
its own schedule and "Discovered - not indexed" drains slowly. The number to
watch is Indexed, and the leading indicator is the crawl-stats file-type split:
HTML should climb well above 5%.

Two things that are NOT the problem, so nobody spends a week on them:

- **Duplicate content.** "Duplicate, Google chose different canonical" is 2
  pages. The ~16k catalog pages are not being dropped as duplicates, despite 56
  of them being named `skill-creator`. Titles were still fixed (`src/lib/seo.ts`)
  but as relevance and click-through work, which that file is explicit about.
- **Core Web Vitals.** Lighthouse on the live home page scores SEO 100,
  accessibility 100, best-practices 100, performance 73 (LCP 6.4s lab, CLS 0,
  TTFB 10ms). Lab LCP is dominated by 141 KB of preloaded fonts and ~697 KB of
  JS across 46 scripts. But CrUX has no field data for this origin at 11 clicks
  a quarter, so Core Web Vitals contributes NOTHING to ranking today. Perf work
  here is a user-experience argument, not a search one. See also the PageSpeed
  section above and the Google Sans Code entry.

**What the impressions say about relevance, which is the real ceiling.** 557
queries, and not one is about agent skills. The top ones are "snippet feature"
(38), "web design guidelines" (32), "aws sso login" (18), "mobile interstitial
ads" (16), "alloydb" (15), "indexnow api" (15). Those are matching the BODY of
individual SKILL.md files — a skill about AWS SSO ranks for "aws sso login" at
position ~33 and earns nothing. The site is being indexed as a mirror of other
people's documentation, which is the one thing it has no chance of winning,
because the original is always a better result.

Nothing in the catalog targets the query someone with the problem this product
solves would actually type. Ranked by expected value:

1. ~~**Category landing pages.**~~ **Shipped Sep 2026.** `/skills` (hub) plus
   `/skills/<category>` for all 28 keys, fully prerendered, each listing its
   top 60 by installs with `BreadcrumbList` + `ItemList` structured data. The
   sidebar chips now point there instead of at `/?cat=`, which turned ~16k
   internal links from "the home page with a filter, canonicalising to `/`"
   into links to 28 keyword-targeted pages. The hub is in the footer, so every
   page on the site links into the tier.
   Three things worth knowing before extending it: the data comes from
   **Typesense, not Convex** (`skillSummaries.tags` is an array and Convex has
   no array-containment index — see `src/lib/category-skills.ts`, which also notes
   that this makes Typesense a second build-time dependency); the page copy is
   reused from `convex/lib/categoryDefinitions.ts` so it cannot drift from the
   rule the tagger applies; and URL slugs are kebab-cased derivations of the
   camelCase keys (`gameDev` -> `game-dev`), round-trip tested in
   `tests/category-urls.test.ts`.
   **Not done: pagination.** Each page shows 60 of up to 1,172 and links to the
   filtered home page for the rest. Deliberate — see `CATEGORY_PAGE_SIZE`.
2. **Internal linking between skill pages.** Measured on a live skill page: 23
   unique internal links, of which exactly TWO go to other catalog pages (the
   org and the repo). Three more are tab links that robots.txt now disallows,
   one is `/compare?…` which is also disallowed, and one is the `/?cat=` link
   above. So the catalog is effectively a crawl dead end — consistent with
   13,556 URLs discovered only via the sitemap and never crawled. The "Similar
   skills / alternatives" item in the embeddings section below is the fix, and
   this is the strongest argument for it yet: it is not just a nice block, it
   is the link graph.
3. **A reason to rank that is ours.** The pages already carry install history,
   change timelines, audit verdicts and fork/alias detection — none of which
   skills.sh or GitHub has. Today most of it is below the fold or behind a tab
   that crawlers are told to skip. Worth deciding what belongs in the Overview
   body, since that is the only page in the cluster search can see.

**One measurement that cuts against a decision already shipped.** The
`/security` tabs are among the best-performing pages in the whole property:
`/site/arkdocs.tos-cn-beijing.volces.com/sd25-pe/security` took 66 impressions
and 1 click, second only to its own directory page, and
`/expo/skills/expo-overview/security` also earned a click. Those URLs are now
disallowed in robots.txt for ISR-write cost. That was the right call on the
evidence at the time, and robots.txt does not remove already-indexed pages, so
they will sit in the index without snippets rather than vanish. But "the tabs
add little to search that the Overview doesn't already carry" (`app/robots.ts`)
is now contradicted by data. If audit verdicts are what earns impressions, the
move is to put the verdict on the Overview, not to re-open the tab.

**Housekeeping, cheap:**

- Bing is still not set up. One-click import from Search Console at
  bing.com/webmasters, and it also feeds DuckDuckGo. Also carries IndexNow,
  which is a push-on-change protocol — a real fit for a catalog with a daily
  sync, and cheaper than waiting to be crawled.
- The home `<title>` deliberately omits an install count where every competitor
  leads with one ("8,021+", "23,600+"). Doing it properly means threading a
  true, cache-consistent number into a prerendered title; see the comment in
  `app/(main)/page.tsx`.
- `skillbundle.app` is a different product with a similar name. Worth knowing
  before reading a branded-query report.

### Parked, with reasons

- **Sentry (or equivalent) error monitoring.** Deferred deliberately, Sep 2026.
  What exists is `error_boundary_shown` (`src/lib/analytics.ts`), which reports a
  COUNT and a `digest` and nothing else: no stack trace, no grouping, no
  alerting, and `app/global-error.tsx` cannot report at all because it replaces
  the document and takes the OpenPanel script with it. So today a production
  error tells you THAT something broke, and you find out WHAT from the Vercel
  logs by grepping the digest. That is workable at launch traffic and stops
  being workable quickly. Cost when picked up: a dependency, env vars, and
  source-map upload wiring.
- **Analytics proxy costs function invocations, and that is the deliberate
  trade (Sep 2026).** `/api/op/*` (`app/api/op/[...path]/route.ts`) is
  OpenPanel's `createRouteHandler`. It replaced two `rewrites()` entries, which
  Vercel served from the routing layer at no invocation cost. Every analytics
  beacon is now a function call, which scales with traffic and runs against the
  general rule of pushing load to the CDN. The script half is hard-cached (ETag
  plus a day of revalidate) so the CDN absorbs most of it; the per-event beacon
  is the part that costs.
  It was not optional. A rewrite forwards the incoming request headers as-is,
  verified against an echo server, so the same-origin path was shipping Clerk's
  `__session` JWT to the vendor on every event. A rewrite cannot strip a header.
  Three-way trade, and the third option is live if the invocation count ever
  bothers you: point the SDK straight at `api.openpanel.dev`. That is zero
  functions and zero leak, because a cross-origin request carries no cookies.
  What it gives up is the ad-blocker resistance the proxy exists for. Two-line
  change in `app/layout.tsx`.
  Worth a look at Vercel's function usage about a week after launch.
- **CSP.** `next.config.ts` sets HSTS, `X-Content-Type-Options`,
  `Referrer-Policy` and `Permissions-Policy`; the header block there argues why
  a Content-Security-Policy is deliberately NOT among them. Doing it properly
  means nonces and a report-only rollout, which is its own change.
- **Separate GitHub token for user-triggered requests (Sep 2026).** Today one
  `GITHUB_TOKEN` (5,000 REST calls an hour) serves both the daily sync and
  user requests: GitHub-only add previews and confirms (`githubOnly.ts`) and
  uncached repo analyses (`recommendations.ts`). So heavy user traffic can use
  up the sync's budget, and a big sync can make user requests fail with "could
  not fetch". A second token used only for user requests isolates the two.
  An app-wide rate limit was tried for this instead (`sharedGitHub` in
  `convex/rateLimits.ts`) and removed before launch: a limit everyone shares
  lets one account at its per-user ceiling lock every paying user out, which is
  worse than the problem it guards against. See that file's header. Pick this
  up if the Convex logs show the sync or user requests hitting GitHub's limit
  (search for "GitHub rate limit hit", logged by `fetchRepoTree` in
  `convex/lib/github.ts`). Related: the GitHub App migration under "Match repo"
  below would also give user requests their own budget.
- **Leaving Vercel (Oct 2026, re-checked Dec 7 2026).** TanStack Start, OpenNext, vinext and Railway compared. Leaning towards TanStack Start on Workers (spike first); Railway plus Cloudflare for static files is the quick fallback. Originally researched the day
  after Start 1.0 and parked: saves ~$200-300 a year for several weeks of work,
  and caching SSR pages on Cloudflare was the unsettled part. Findings, the
  porting inventory and how to start a spike are in
  [docs/tanstack-start-migration.md](docs/tanstack-start-migration.md).

### Google Sans Code was preloaded on every route: resolved (Dec 2026)

On Next, `next/font` preloaded the mono on every route, used or not (34 KB on
`/official`, which sets no mono). Since Dec 9 2026 the font is self-hosted from
`src/fonts/` with a plain `@font-face` in `src/fonts.css` and no preload, so
a browser fetches it only on pages that set mono text.

### Public bundle pages in the sitemap — Aug 2026

Parked while shipping `app/sitemap.ts` (PR #68), which covers the catalog
(skills, orgs, repos, well-known sources) but lists no `/bundle/[id]`. Public
bundles are real indexable pages with real titles, so this is a genuine gap
rather than a decision — it just wants its own thinking:

- The set is user-generated and grows without bound, unlike the catalog, so it
  needs a size story before it needs code. `generateSitemaps` chunking (see the
  note in `app/sitemap.ts`) is the escape hatch if the two together approach
  50k URLs.
- `bundles.isPublic` can flip, and `app/(main)/bundle/[id]/page.tsx` already
  emits `robots: { index: false }` when it is false. A sitemap that lags that
  flip advertises a noindex page. Note the loader is now UNTAGGED and runs on
  `cacheLife("days")` alone (PR #75 — the header in `app/sitemap.ts` argues
  why), so "the entry's cache tag" is no longer a thing to tune: the real
  choice is between accepting up to a day of lag on a flip, adding the
  sitemap-specific tag that file describes as the escape hatch and pinging it
  from exactly one place, or deciding the churn makes bundles not worth listing
  at all.
- `lastmod` is easy here in a way it isn't for skills: `bundles.updatedAt`
  (optional, falling back to the required `createdAt`) is exactly the timestamp
  the field means, with no coalescing argument to make.

### Server-render the version diffs (`@pierre/diffs/ssr`) — Aug 2026

**Prize:** delete ~420 KB of client JS from the skill detail route entirely, and
make expanding a history row instant instead of a load.

The 420 KB is currently code-split and only downloads when someone expands a
row (`loadDiffModule` in `src/components/skill-history-row.tsx`). Measured against a
production build, it is absent from the skill page's initial load — so this is
about making the _interaction_ free, not fixing a regression.

**Why it's a project, not a tweak.** Three things have to move together:

1. **We use `CodeView`; the preloaders don't cover it.** `@pierre/diffs/ssr`
   exposes `preloadFile`, `preloadFileDiff`, `preloadMultiFileDiff`,
   `preloadPatchDiff`, `preloadPatchFile` — each spreads into the matching
   `File` / `FileDiff` / `MultiFileDiff` / `PatchDiff` component. There is no
   `preloadCodeView`. `src/components/skill-history-diff.tsx` documents why it uses
   `CodeView` ("the library's own advice" — `FileDiff` conflicted over the
   rendering surface and logged a console error), so this needs that decision
   revisited first.
2. **Content lives in Convex storage blobs.** `versionEntry.contentUrl` is a
   storage URL fetched at view time; SSR means fetching both sides on the
   server. That's fine inside the page's `'use cache'` scope (paid once per
   cache period, not per reader) but it is new server work.
3. **The range selector is combinatorial.** The newest row can compare against
   any older version, up to the 50-version query limit. Prerendering every pair
   is O(N²) for content behind a collapsed disclosure. Realistically only the
   default pair per row (N-1 diffs) could be prerendered, with the rest still
   loaded on demand — so the client renderer probably cannot be dropped
   entirely unless the range selector also changes.

**Encouraging fact:** `node_modules/@pierre/diffs/dist/react/` contains **no
shiki reference at all**. The whole 420 KB comes from the main `@pierre/diffs`
entry, which we import only for `parseDiffFromFile`. Move parsing to the server
and the client could plausibly need nothing heavier than `/react`.

Order of work if picked up: (a) confirm `FileDiff` can be styled to match what
`CodeView` gives today, (b) prerender the default pair per row inside the
existing cached loader, (c) measure the HTML weight added to every skill page
before committing, since most readers never expand a row.

### CodeView renders late, so the diff panel can't be animated (Aug 2026)

`src/components/skill-history-row.tsx` opens its diff panel with `duration-0`. That
is a deliberate workaround, not an oversight — the animation cannot be made
correct while `CodeView` behaves the way it does.

**What happens.** `@pierre/diffs`' `CodeView` populates its shadow root
_asynchronously after mount_. Measured on a real ~11 KB SKILL.md:

```text
+  0ms  rows=0    ← panel opens; Base UI measures here, writes var=352
+ 45ms  rows=10   ← content appears, +72px
+236ms  panel=424 ← transition ends, height reverts to auto, snaps
```

Base UI's Collapsible reads the panel height **once** on open and never
re-reads. So it animated toward a number that was already 72px stale by 45ms,
then jumped when the transition finished. Not fonts — `document.fonts.status`
was `loaded` for the whole capture, with `document.fonts.ready` awaited first.

**Why it looked fine locally.** Purely content size. A ~600-byte seeded fixture
renders inside one frame; a real SKILL.md takes 45–77ms. Every local skill had
tiny seeded history, so this only ever reproduced on production data.

**What does NOT work** (tried, measured, reverted): `CodeView` exposes a ref
handle with `getInstance()`, and the instance has `render(immediate?: boolean)`.
Calling `render(true)` from a `useLayoutEffect` — which runs before the parent
Panel measures, since child layout effects run first — changed nothing; the
shadow root still held zero rows at open. There is also no post-render hook:
`onPostRender` exists on `UnresolvedFile` only, not `CodeView`.

**If revisited**, roughly in order of preference:

1. Report upstream — a way to render synchronously, or a mounted/ready callback
   on `CodeView`, fixes this properly.
2. Retarget the panel: `ResizeObserver` on the content rewriting
   `--collapsible-panel-height` so an in-flight transition follows. Verified to
   work, but it is a workaround, and it belongs next to `CodeView` rather than
   in the shared `cubby-ui/collapsible.tsx` — the collapsible is not at fault.
3. Leave `duration-0`.

**To reproduce locally** you need real content, since seeded fixtures are too
small. Read a skill's versions off production (public query, read-only):

```bash
npx convex run --prod skillVersions:listForSkill '{"source":"pbakaus/impeccable","skillId":"impeccable"}'
```

then seed those `contentUrl`s into dev. `devSeed.ts` has no importer for that
today — it was written and removed once. `seedVersions`' shape is the model:
an `internalAction` that fetches each URL, `ctx.storage.store`s the blob, and
calls `insertSeededVersion` oldest→newest to keep the `previousSyncHash` chain
intact. Note it overwrites the target skill's history, so seed onto a throwaway
skill rather than one you rely on for the History UI.

### Parked from the 16.3 adoption pass (Aug 2026)

**TypeScript 7 — wait for 7.1.** `pnpm add -D typescript@^7` installs cleanly and
`tsc --noEmit` passes on this codebase (326 unit tests green too), but
`pnpm lint` dies with
`TypeError: Cannot read properties of undefined (reading 'Cjs')` from
`@typescript-eslint/typescript-estree`. Not a version-pin problem: even the
latest `typescript-eslint@8.66.0` declares `typescript: ">=4.8.4 <6.1.0"` and
there is no v9 line. Reverted to `^5`.

This is a known, reported issue and the fix is expected in **TypeScript 7.1** —
migrate once that ships. The bump is one line, and
`experimental.useTypeScriptCli` already defaults to `true`, so `next build` picks
up the native `tsc` automatically. Do **not** work around it with
`useTypeScriptCli: false` — with TS7 installed that makes `next build` exit.

**Enable the /dev admin e2e.** `e2e/authenticated/dev.spec.ts` covers the
admin _gate_ today (a signed-in non-admin gets notFound, not a redirect or an
empty dashboard) and that runs on every CI job. The admin-view half is behind
`E2E_ADMIN=1` because it needs the e2e user in Convex's `ADMIN_EMAILS`, which is
a deployment config change rather than a code one. To turn it on:
`npx convex env set ADMIN_EMAILS "joncorone@gmail.com,e2e+clerk_test@skillbundle.dev"`
on the dev deployment, then set `E2E_ADMIN=1` in the workflow env. Left off by
default so a test identity is not silently granted admin.

**Instant Insights: works — beware stale dev servers.** An earlier note here
claimed the validator was broken upstream. That was wrong, and the correction is
worth keeping: a `next dev` process that has been running a long time across many
HMR cycles starts throwing
`InvariantError: Cannot access "moduleLoading" without a work store`
from `app-render/instant-validation/` on nearly every route, static and dynamic
alike. It looks exactly like a framework bug. It isn't — restart `next dev` and
every route validates clean, including non-prerendered dynamic params.

If Instant Insights reports that invariant, restart the dev server before
believing it or filing anything.

`experimental.instantInsights.validationLevel` is still pinned to `'warning'` in
`next.config.ts`, because the docs warn the framework default may change to a
build-gating level without that counting as breaking.

**Not adopted, with reasons** (so they don't get re-proposed): `supportsImmutableAssets`
(an opt-_out_ for adapters that already enabled it; the docs warn setting it
against an unsupporting adapter breaks deployments — it's Vercel's call, not
ours), `'use cache: private'` for the bundle auth read (owner-vs-viewer state
going up to 5 minutes stale on a page with a visibility toggle is a correctness
hazard), `next/root-params` (N/A — every dynamic segment lives under `(main)`, a
route _group_; nothing exists above the root layout), and the Rust React
Compiler (declined for now). `typedRoutes` would type-check the hand-built
`skillHref`/`ownerHref`/`compareHref` strings and is worth a look later.

**Runtime prefetching — declined, not missed.** The params-into-Suspense split
on the catalog routes is the prerequisite the guide names, not the finish line:
a default link warms only the shared App Shell, so every client navigation into
`/[org]`, `/[org]/[repo]` and `/site/[source]` commits a real breadcrumb whose
URL-dependent crumbs are Skeletons, plus a skeleton `h1`, and resolves the org
name a beat later — even though it was in the href that was clicked. Resolving it ahead of the click means
`<Link prefetch={true}>` plus caching behind the URL-data read
(`node_modules/next/dist/docs/01-app/02-guides/runtime-prefetching.md`).

Declined because each per-link runtime prefetch is a **server invocation per
prefetchable link**. A listing page renders ~100 rows, so viewport prefetching
would turn one shell fetch into a hundred function calls — precisely the load
this app pushes onto the CDN and Convex instead (see the Vercel-plan note in
docs/architecture.md). If it's revisited, hover-triggered prefetch on the
highest-intent links is the version worth measuring, not the viewport default.

### Monitoring pivot: state, decisions, and what is left (Aug 2026)

Why any of this exists: skills.sh (which is Vercel) launched Packs, which does
bundle-and-install better than we can, and their v1 API already serves
leaderboards, trending/hot, curated, audits, duplicate flags and semantic search
— all of which the catalog was re-rendering. The defensible position left is the
one thing a registry has no incentive to build: telling you when a skill you
depend on **changed, broke, or became unsafe**. Full positioning lives in
PRODUCT.md, which was rewritten for this.

**Decisions already made. Do not relitigate without new information.**

- **No email/push.** The product is pull: you open the app and see what changed.
  This killed the notifier, the alert-severity ladder, and the `skillWatchers`
  inverted index (built, then deleted — it existed only to answer "who do I
  email about this skill", and nothing else needs that direction).
- **"Since you last looked" instead of alerts.** One `bundles.lastViewedAt`
  timestamp. Baseline is `max(lastViewedAt, addedAt)` per skill so a newly added
  skill does not arrive carrying months of unread history.
- **A bundle IS a watchlist.** No separate bookmark primitive. Watching a skill
  means it sits in a bundle; a default bundle covers the one-click case.
- **Skill checkup via lockfile: dropped.** `~/.agents/.skill-lock.json` does
  track source, but it lives on the user's machine and most installs are global
  rather than committed, so a web app cannot read it. Accepted consequence: we
  track "skills you care about", not "skills you have".
- **Set-aware search and semantic dedup: dropped.** Both depended on the above.
- **One-link model.** `isPublic` collapses into a single toggleable share link.
  Built.

**Shipped and committed** (`66fd930`, `4c08500`, `c7a2a00`):

- `skillVersions` archive: raw SKILL.md per change in file storage, metadata
  inline, captured at BOTH content-write paths. Descriptions stored inline in
  full because a description change is the high-severity event (it decides when
  an agent invokes a skill).
- `skillAudits` keeps its previous verdict instead of overwriting it.
- Unread state: `lastViewedAt` and `markBundleViewed`. (`listUnreadCounts` and
  `changedSinceViewed` were also built and have since been DELETED — nothing
  read them, and they defined "changed" as a bare `contentUpdatedAt >
baseline`, which ignores audit regressions and delisting. That is a different
  answer from `resolveSkillChange`, which drives both surfaces users see.)
- Read API in `convex/skillVersions.ts`: `listForSkill`, `getVersions`,
  `getAuditChange`, `listRecentChangesForUser`.
- Skill-page History UI (`src/components/skill-history.tsx`) on `@pierre/diffs`.
- Daily per-repo freshness sweep (`convex/freshness.ts`) plus tiered content
  cadences: GitHub 30-day backstop behind the sweep, well-known daily.
- Social teardown: `/explore`, stars, forks, copy counts, featured placement,
  public-bundle search, and the `bundleStats` / `bundleStars` tables are gone.
- Bundle page rebuilt as a register (`src/components/bundle/bundle-register.tsx`):
  one row per skill, ordered by consequence, with a tally above it and install
  demoted to a disclosure. `markBundleViewed` is wired back on, which the
  register earns by showing each change inline. Steady rows collapse behind
  their own count, so a healthy 40-skill bundle is a short page rather than 40
  em-dashes, and the table carries a `max-h` so its sticky column strip has
  something to stick inside.
- Edit mode is the same register, not a separate card grid — and since the panel
  review, the same register INSTANCE. The page renders one `<BundleRegister>`
  and hands it the staged groups plus row handlers when editing; staging lives
  in `src/hooks/use-bundle-edit-session.ts` so both modes can reach it, and
  `BundleEditChrome` holds only the picker, the save bar and the discard dialog.
  Two instances used to mean React unmounted one and mounted the other, so your
  section folds and your scroll position reset on every save. Rows keep their
  consequence ordering and condition text while you stage adds and removes, so
  the skill you came to remove is the first row and still says why.
- One-link model: `isPublic` plus a separate `shareToken` URL collapsed to one
  link and one switch. Bundles are created closed and the Pro gate on privacy is
  gone. `listChangesForBundle` and the dashboard feed share one
  `resolveSkillChange` so their ranking cannot drift.
- Pricing rebuilt as a comparison plate (`app/(main)/pricing/pricing-plate.tsx`)
  with the tiers re-cut: free covers 25 watched skills, Pro is $5/mo for
  unlimited watching + repo matching + unlimited GitHub-only adds. The 3-bundle
  cap is gone (it metered organisation, not dependence) and `maxBundles` is
  replaced by `maxWatchedSkills`, counted distinct across bundles. Security
  regressions are free on every plan, permanently.
  Sept 2026: the plate was replaced by two cards
  (`app/(main)/pricing/pricing-cards.tsx`, Pro as "Everything in Free, plus");
  brief in `.impeccable/surfaces/app-main-pricing-page-tsx.md`.
- Dashboard change panel (`app/(main)/dashboard/change-feed.tsx`). The feed
  query now carries audit regressions as first-class rows, ranks by consequence
  ahead of recency, drops baselines (no previous content = no diff to show), and
  trips a mass-change breaker. `markAllBundlesViewed` clears it in bulk and is
  currently the ONLY thing that clears it. `devSeedFeed.ts` populates it
  locally.

**Deployed Aug 8 2026.** The archive and the sweep are both live in production.

**Closed Aug 9 2026: the sweep verified clean.** The initial production run hit
two bugs (an infinite chain loop, and over-flagging every first-seen skill),
both fixed in `6b1aea3`. A clean reading was taken on Aug 9:

    reposSweptInLast25h  1623 / 1624 tracked
    skillsFlagged        0        (skillsFlaggedCapped false)
    skillsWithNoVersions 0        (of a 300-row tail sample)
    versionsBaseline     12,625   (versionsCapped false)

Re-check with `npx convex run freshness:sweepHealth --prod`. `skillsFlagged` in
the thousands means over-flagging has returned and the sweep has become a daily
full-catalog re-download — that is the number to look at first. A
`reposSweptInLast25h` far below `reposTracked` means the chain did not finish;
see the silent-chain note below before assuming a code fault.

Note `versionsBaseline` is 12,625 rather than ≈ 0. An earlier draft of this
section expected ≈ 0 "now that bootstrapping is done"; that was written before
the one-time baseline backfill, which deliberately wrote a row for every skill.
It falls back toward 0 once those age past the 24h window.

Why a dedicated check rather than reading a row count: "the counter stopped
going up" is what a stalled chain looks like AND what a finished one looks like.
That ambiguity is exactly how the loop bug survived being watched.

**Remaining work:**

- **The dashboard feed checks at most 500 watched skills per load, and the
  unchecked tail never rotates.** `MAX_FEED_CANDIDATES` in `skillVersions.ts`
  bounds the fan-out — `resolveSkillChange` costs 2-3 indexed reads per skill,
  and unbounded it eventually exceeds Convex's per-query read ceiling, which
  fails the dashboard outright rather than degrading. So the cap has to exist.

  What is wrong is that it is not eventual. Candidates sort by baseline
  ascending (least recently seen first) and `markBundleViewed` sets a bundle's
  `lastViewedAt` to now — which gives its skills the NEWEST baseline and sorts
  them to the BACK. So the tail is the recently-seen tail, and it stays there:
  the same 500 are re-scanned on every load, forever.

  The UI is honest about it (`CoverageNote` in change-feed.tsx states how many
  of how many were checked, and the light goes neutral rather than green), but
  honest is not the same as covered. A skill in the tail could be delisted for
  months and never reported.

  The fix is a persisted per-user scan position — store where the last load
  stopped, resume from there, wrap around — so coverage is eventual rather than
  never. That is real per-user state and did not belong in the review pass that
  found it.

  UNREACHABLE below 501 distinct watched skills, and free caps at 25. This
  needs a heavy Pro account to matter at all, which is why it is parked rather
  than scheduled. Revisit if anyone gets near it.

- **Re-measure the mass-change threshold.** `MASS_CHANGE_THRESHOLD` in
  `skillVersions.ts` is 750, which is ~5x an ESTIMATE (~16.0k live skills at
  the measured 27.5%/month is ~150 changes/day), not a measurement. Under ~3x a
  busy day it fires on ordinary Tuesdays; far over it never fires at all.

      npx convex run skillVersions:changeRateHealth --prod

  Read `realChanges` per day — IGNORE `baselines`, which is the one-time
  backfill and says nothing about the change rate. Take several days: the rate
  is lumpy, and one reading times thirty is how the previous estimate went
  wrong. Then set the constant to ~5x a busy day.

  **From roughly 2026-08-16, not September.** An earlier version of this entry
  said mid-September, reasoning that the archive was slowly backfilling itself
  at ~459/day. That model was wrong — the archive only ever wrote on a CHANGE,
  so it was never going to fill on its own. The one-time backfill (2026-08-09)
  gave every skill a baseline, so real change data has been accruing since
  then, and a week of it is enough.

- **Nothing prunes the version archive.** `skillSnapshots` has a retention
  cron (06:45 UTC, 180 days, `pruneSnapshots`). `skillVersions` has no
  equivalent — the only code that deletes a version row is `devSeed`'s
  teardown, which is gated against production. The two `ctx.storage.delete`
  calls in `recordSkillVersion` release the INCOMING blob on a no-op write
  (dead skill row, or a duplicate hash from a retry); they never touch stored
  rows. `MAX_VERSION_LIMIT = 200` is a read cap, not retention.

  Rows are cheap; the blobs are not. Every version stores the full raw
  SKILL.md in file storage, and the 2026-08-09 backfill wrote ~12,600 of them
  in one pass — already the bulk of what is there. Growth from here is one
  blob per real change, which is the same number
  `skillVersions:changeRateHealth` reports, so the threshold re-measurement
  above sizes this too. Do that first; there is no point designing retention
  against a guess.

  One asymmetry worth knowing when you do: `markDelistedSkills` explicitly
  deletes a delisted skill's `skillEmbeddings` row to save storage, but leaves
  its version rows and blobs. A skill can leave the catalog for good and keep
  its full archive.

  NOT scheduled, because the shape is a product decision and not a cleanup. A
  monitoring product deleting its own history is a feature change. The
  plausible options — cap versions per skill, drop the blob but keep the row
  and its description diff, or age out on a window — differ in what a user
  loses, so pick deliberately rather than reaching for the snapshot cron's
  pattern because it exists.

**Loose ends worth knowing about:**

- **The daily sweep stopped after 146 of 1,624 repos on 2026-08-09, and we do
  not know why.** Re-running it by hand completed the full walk (1,623/1,624),
  so the code is not simply broken. Two candidates, neither confirmed:

  1. A Convex deploy landed mid-chain. An interrupted action just stops — no
     error, no log, no retry — which matches a partial run with no abort line.
  2. It was the first production run after the sweep changes in this branch,
     notably `touchSweepState`, which fires a mutation on every 304 where the
     old code wrote nothing. That turns a near-write-free walk into ~1,600
     round-trips, and one throw anywhere kills the chain. Weakened by the
     manual re-run succeeding, but "intermittent under load at 04:00 UTC" and
     "fine by hand at midday" are compatible.

  The evidence is gone: Convex evicted the logs (the baseline backfill flooded
  them), and the manual re-run overwrote the per-repo `sweptAt` timestamps that
  would have shown which 146. Suggesting that re-run before dumping the table
  was a mistake.

  **Instrumented rather than guessed at.** The `sweepRuns` table now records one
  row per walk, with progress written on every chain link and `finishedAt` set
  only on a real ending. `sweepHealth` surfaces `lastRunFinished`,
  `lastRunOutcome` and `lastRunReposSwept`, so a chain that dies is stated
  outright instead of inferred from a low repo count. Verified on dev: a run
  reads `finished: false` with a climbing count while in flight, then closes
  `complete`.

  **The open question resolves itself on the next few 04:00 UTC runs** (9pm
  Pacific). Completing means 2026-08-09 was a one-off. Dying again means
  candidate 2, and the row will say where it stopped.

- ~~`skillVersions.suppressed` is declared and nothing sets it.~~ Dropped
  Aug 2026. The mass-change breaker got built at READ time instead
  (`isCatalogWideChangeEvent` in `skillVersions.ts`), because at write time you
  cannot know you are the 3rd of 3,000, so the per-row flag never had a writer.
  Worth noting for the two-deploy rule below: this one came out in a _single_
  deploy, because no row ever carried it. The dance is only needed when the
  field has been written.
- ~~The dashboard feed hides a change whose only archived version is a
  baseline... do not read an empty feed as proof that nothing changed until
  roughly Sep 2026.~~ **Closed 2026-08-09 by backfilling every baseline.**

  The reasoning behind that caveat was wrong, not just its date. It assumed the
  archive was slowly filling itself in. It was not: the archive only writes on a
  CHANGE (`archiveSkillVersion` is gated on `outcome.changed`), so a skill that
  never changed would never get a first row — not in a month, not ever. Coverage
  would have crept up only as skills happened to change, and each skill's FIRST
  change would still be swallowed as its baseline, leaving the user told nothing
  until the second.

  `skills:backfillArchiveBaselines` closed it in one pass: 12,625 baselines, all
  300 of the tail sample covered, verified with `sweepHealth`. Every skill now
  has a comparison point, so the NEXT change to any skill is reportable. An
  empty feed can be read as an empty feed.

- **Dropping a Convex field takes two deploys.** Worth remembering next time:
  the schema is validated against existing documents, so a field cannot leave
  `schema.ts` while any row still carries it. Declare it deprecated-optional,
  ship a migration that strips it, run that everywhere, THEN remove it and
  deploy again. Done for `shareToken` / `featuredAt` in Aug 2026; the migration
  was deleted afterwards because it could not outlive the fields it referenced.
- Virtualising the register was listed here and was never a real problem:
  bundles cap at 100 skills (`MAX_BUNDLE_SKILLS`) and 100 table rows render
  instantly. Removed rather than carried.
- Resolved Dec 2026: `next.config.ts` carried a Turbopack alias for
  `@shikijs/themes/horizon-bright`, which `@pierre/theming` imports. The note
  here said no published `@shikijs/themes` had that theme. Wrong: 4.0.0 onward
  export it. The app pinned Shiki 3.22, which predates it. Moving to Shiki 4.6
  removed the alias (and the matching one in `vite.config.mts`), and collapsed
  the two Shiki cores the diff viewer had pulled in into one.
- The diff renderer wraps long lines rather than scrolling them. That is forced,
  not preferred — CodeView's horizontal scroller lives in its shadow root while
  the vertical one has to live outside, and no placement of the height cap
  merges them (measured, including `max-h-96 overflow-auto` directly on
  CodeView). If this ever hosts code-dominant files, add a wrap toggle rather
  than flipping the default.

### skills.sh API auth: migrated to Vercel OIDC, key kept as fallback (Aug 2026)

Built. What is left is deployment config, listed at the bottom.

**What the API does now**, measured Aug 11 2026:

    GET /api/v1/skills             401 authentication_required   (no credential)
    GET /api/v1/skills             200                           (sk_live_ key)
    GET /api/v1/skills             200                           (relayed OIDC token)
    GET /api/v1/skills/audit/...   200                           (no credential)

The audit endpoint answering unauthenticated is an enforcement gap, not a
promise. Don't plan around it.

**The awkward part:** the OIDC token is minted per-request inside a Vercel
runtime, and our whole sync runs on Convex crons, which have no Vercel request
context. So "use the documented credential" is not a header swap, it is a relay.

**What was built:**

1. `app/api/skills-token/route.ts` mints a token via `getVercelOidcToken()`,
   gated by `SKILLS_TOKEN_SECRET` (same arrangement as `/api/revalidate`).
2. `convex/skillsAuth.ts` caches it in the single-row `skillsAuthToken` table,
   refreshed hourly by cron. **Hourly because the runtime token lives 2h, not
   the ~12h the Vercel docs claim** — see the measurement below.
3. `loadSkillsAuth(ctx)` in `convex/lib/skillsAuth.ts` is called once per action
   and threaded through, so a sync that fans out thousands of upstream calls
   still costs one query. It never refreshes, deliberately: refresh is a
   scheduled job so parallel actions can't stampede our own relay.
4. `convex/lib/skillsApi.ts` sends the OIDC token, and retries once with
   `SKILLS_SH_API_KEY` on 401/403 only. Not on 429 (the limit is per team and
   project, so a second credential just spends both) and not on 5xx (that is
   `withTransientRetry`'s job).

**OIDC is primary and the key is the fallback, not the reverse.** An earlier
draft of this entry had it backwards, on the reasoning that preferring the key
changes nothing day to day. That is exactly the problem: a fallback that never
executes is a fallback that is broken on the day it is needed. Running OIDC on
every sync means a breakage shows up as a bad day, and the day the key is
retired is a non-event.

**The fallback is silent by design** (the catalog keeps syncing either way),
which is why `/dev` has a "skills.sh API auth" panel. Without it, a broken relay
would go unnoticed until the key itself died, which defeats the point of
migrating. `getSkillsAuthStatus` mirrors `loadSkillsAuth`'s expiry margin
exactly, so what /dev shows is what the next sync will do.

**Verification that made this safe to build** (Aug 11 2026, from a non-Vercel
machine, which is the case that matters):

- A relayed token authenticates on all five endpoints: listing, search, curated,
  detail, audit. skills.sh verifies the JWT (`iss` `https://oidc.vercel.com/jon-dev`,
  `aud` `https://vercel.com/jon-dev`, subject
  `owner:jon-dev:project:skillbundle:environment:development`) and does NOT
  require the request to originate from Vercel infrastructure.
- OIDC Federation is available on our plan (we are on Vercel Pro now).
- A token minted by a real deployment (preview, PR #64) authenticates against
  skills.sh too, so environment scoping is not a gate: subject
  `owner:jon-dev:project:skillbundle:environment:preview` works the same.

**Three documented things that turned out not to be true**, all worth knowing
before building on them:

- **The runtime OIDC token lives 2h, not ~12h.** Measured Aug 12 2026 against a
  real deployment: `exp - iat` is exactly 7200s, and the token is minted fresh
  per request. The docs' "rotated roughly every 12 hours" does describe the
  token `vercel env pull` writes for local dev, which is almost certainly where
  the number comes from. Do not size a refresh interval off a locally pulled
  token: this was built as a 6h cron on the 12h figure and would have spent two
  hours in every six on the fallback key while looking migrated. Caught only
  because the preview deployment was tested before merge.

- **No `X-RateLimit-*` headers on any response**, on either credential, despite
  the docs promising them on every authenticated request. So there is no free
  signal for which credential served a request, and no way to see how close to
  600/min we are. Our own bookkeeping is the only source.
- **The key is not an orphaned legacy path.** A garbage bearer token returns
  `Expected a Vercel OIDC token (JWT) or an sk_live_... API key`, so their auth
  layer still names it. It is undocumented, not abandoned. That is why this was
  worth doing deliberately rather than urgently.

Rejected alternative, still rejected: proxying every skills.sh call through a
Vercel route. The sync is thousands of staggered per-skill actions carrying
multi-MB `files[]` payloads, so that converts one cron chain into thousands of
function invocations. The relay costs ~24 invocations a day and keeps all sync
bandwidth on Convex.

**Left to do (deployment only).** Until these are set, every call runs on the
key exactly as before, and /dev says so:

    # Vercel (production), same value on both sides
    SKILLS_TOKEN_SECRET=<secret>

    npx convex env set SKILLS_TOKEN_URL https://skillbundle.dev/api/skills-token --prod
    npx convex env set SKILLS_TOKEN_SECRET <secret> --prod
    npx convex run skillsAuth:refreshToken --prod   # don't wait up to an hour for the first cron

Keep `SKILLS_SH_API_KEY` set. It is the fallback now, and removing it would turn
a relay outage into a sync outage.

Strategic note, not just an ops note: skills.sh is Vercel, and OIDC auth scopes
every consumer to a Vercel team and project with `owner_id` / `project_id` /
`environment` logged per request. Our entire catalog is downstream of an API
that a competitor controls, meters, and can identify us on. Migrating to their
documented credential does not change that, it just stops us depending on an
undocumented path as well. That is the backdrop for any decision about what this
app should be.

**If we ever host somewhere other than Vercel (Railway, Fly, a VPS).** Nothing
here has to be reverted. The whole chain degrades to the pre-migration behavior
on its own: `getVercelOidcToken()` throws with no Vercel request context, the
route returns 503 `oidc_unavailable`, `refreshToken` records that and stores no
token, `loadSkillsAuth` finds nothing usable, and every call goes out on
`SKILLS_SH_API_KEY`. That is not a prediction: it is exactly what happened
testing the route on localhost, which hits the same root cause a non-Vercel host
would. `/dev` reads "Legacy API key" with the relay error underneath, so it is
visible rather than mysterious.

One cleanup if that day comes: the hourly cron would keep logging a failed
refresh forever. Unsetting `SKILLS_TOKEN_URL` does not silence it (the message
just becomes "not configured"), so drop the cron entry in `crons.ts` instead.

The real constraint is not this code, it is that skills.sh's only documented
credential is a Vercel OIDC token. Hosting elsewhere means depending entirely on
the undocumented `sk_live_` key with no supported path when they retire it,
which was equally true before this migration.

But the relay shape gives us an out a direct integration would not. Because what
MINTS the token is decoupled from what USES it, the app could live on Railway
while one minimal Vercel project keeps serving `/api/skills-token` alone. Convex
calls it hourly, so 24 invocations a day, trivially inside a free plan. Worth
recording because it inverts the obvious read: this migration lowers the cost of
leaving Vercel rather than raising it. Without it, "authenticate the documented
way" and "host on Vercel" would be the same decision.

### Embedding-powered catalog features (parked while monitoring is the focus)

Context (Aug 2026): skills.sh launched Packs and their v1 search API now does
semantic search on multi-word queries, so "we have embeddings and they don't" is
false. What is still true is that **their embeddings only answer query → skill.
Nobody uses embeddings for structure**: skill ↔ skill relationships, clustering,
overlap, mapping. Every idea below lives in that gap, and all of them run over
the 512-dim `voyage-4-lite` vectors already sitting in `skillEmbeddings` (500+
install skills only since Oct 2026; see `convex/lib/aiFloor.ts`).

The pairwise math is already written: `cosineSimilarity` and the
`cosineSimilarityBetween` internalQuery in `convex/skills.ts`, with a threshold
table in the comment above them, measured for voyage-4-lite in Oct 2026: ~1.00
verbatim copies, ~0.90 sibling skills from one publisher, ~0.80 same task area,
~0.70 loosely related, under 0.55 unrelated. Those thresholds are the tuning
input for everything here, and they are model-specific.

Deliberately **not** in this list: semantic dedup at catalog scale, and set-aware
search ("find me an X that doesn't overlap what I have"). Both were considered and
cut — dedup wasn't wanted, and set-aware search depends on knowing a user's
installed set, which the dropped lockfile-checkup idea was going to supply.

**1. Similar skills / alternatives on catalog pages.** Every skill detail page
gets a "related" block of its nearest neighbors. Do NOT run an O(N²) sweep over
~16k skills; instead query each skill's own vector against the existing
`by_embedding` vector index with a small limit — one cheap call per skill, reusing
machinery that's already tuned. Store the neighbor list on `skillSummaries` so it
renders from the slim row. Smallest item here, and it doubles as the SEO play:
real internal linking across catalog pages, which is the only search angle we have
against skills.sh (they own the canonical page for every skill and will always win
the head terms). Also makes `/compare` self-suggesting instead of requiring the
user to already know what to compare.

**2. Auto-derived topics.** Cluster the catalog's embeddings (k-means or HDBSCAN),
label each cluster from its centroid-nearest member or a cheap LLM pass over the
top ~10 descriptions. Batch job, not per request. Worked example from a real
machine's installed set: `next-cache-components-adoption` +
`next-cache-components-optimizer` + `next-best-practices` cluster into "Next.js
caching"; `impeccable` + `baseline-ui` + `building-components` +
`web-design-guidelines` + `html` + `css-motion-systems` cluster into "frontend
design". Nobody wrote those categories — they fall out of the vectors.

Why it beats skills.sh: their `/topics` is hand-curated (7 buckets: React,
Next.js, Design & UI, Mobile, Databases, Testing, Marketing) and covers what
someone thought to create. Derived topics cover what exists, including emerging
clusters the week they form. This is also the honest way to close the technology-
tagging gap described in AGENTS.md, and it would finally populate the
`technologies` prop on `src/components/skill-card.tsx` that nothing feeds today.

**3. Ecosystem map.** UMAP/t-SNE the whole catalog from 512 dims to 2, precompute
offline, render as a static explorable scatter where position means similarity.
Dense blobs are saturated categories, empty space is unbuilt territory, and
colouring dots by install count shows where lots of people are building the same
unwanted thing. Nobody has made a picture of this ecosystem. Honest framing: this
is marketing and portfolio value, not product value — nobody pays for a map — but
it is one offline batch job over vectors we already have, and it is the most
shareable artifact on this list.

**4. Author tools.** Different audience: people writing skills, not installing
them. Point it at a SKILL.md and get "this overlaps 0.91 with these six existing
skills," plus whether the description is distinctive enough to trigger reliably
instead of colliding with something already popular. Vercel serves consumers;
nobody serves authors, and authors are small, motivated and vocal. Treat as a
distribution/credibility wedge, not a revenue line.

Sequencing note: #1 is a weekend and improves the catalog whether or not anything
else lands. #2 is the next-cheapest. #3 any time. #4 is independent of all of them.
None of these block or are blocked by the monitoring work.

### TypeSafe Jev: possible features to revisit (Sep 2026)

Jev (TypeSafe's first "System One" model, docs at https://docs.typesafe.ai/llms.txt)
does not generate text. It reads a `state` and answers typed questions: a
Choice (pick one option), a Noul (probability a yes/no holds) or a Score (a
position on levels you describe). It is billed on input only, at $0.042 per
million tokens, so tagging the whole ~16k catalog is a few dollars and the
~4,400 SKILL.md changes a month are about $1. The limits that matter: it can't
invent options, it is weak on counting, dates and long irrelevant context, and
text written to steer it can move its answers. The JS SDK is `fetch`-based, so
it runs in a Convex action with the key server-side.

**Category tags are built** (`convex/tags.ts`, branch `category-tags`, Sep
2026): 28 categories, a Category filter on the home page, and a Categories
block in the skill page sidebar. Tuned on a 150-skill sample over three runs;
the tuning lessons are in `convex/lib/categoryDefinitions.ts`. Prod rollout,
once, in this order. Steps 1 to 3 happen **before merging**: merging ships the
Category picker, and until the prod search index has the `tags` field, the
picker's count request and any `?cat=` search fail outright.

1. From the `category-tags` branch: `npx convex env set TYPESAFE_API_KEY
<key> --prod`, then `npx convex deploy`. The live site keeps working
   against it; the new fields are all optional.
2. `npx convex run typesense:resetCollection --prod`, then immediately
   `npx convex run typesense:syncCatalog --prod`. This adds the `tags`
   field; the index is briefly empty in between.
3. `npx convex run tags:markAllForTagging --prod` (~16k skills, ~30 minutes,
   ~$3.60). If the logs show "Tagging failed for N/N skills" (every skill in
   a batch failed), the chain has stopped: re-run
   `npx convex run tags:tagSkillsBatch --prod`. A partial count like 1/25 is
   normal; those skills are retried on later runs.
4. Merge the PR.
5. Once tagging finishes: `npx convex run typesense:syncCatalog --prod` so
   search has every skill's tags (otherwise the 07:00 daily sync catches up),
   then `npx convex run skills:publishSkillUpdate --prod` so cached skill
   pages show their categories.

Follow-up worth doing: **technology tags** (Next.js, Supabase, Playwright…).
Code finds technology names mentioned in the SKILL.md from a hand-kept list
of names and spellings, and Jev decides per mention "is this skill about X or
does it only mention it?". That fills the unused `technologies` prop on
`src/components/skill-card.tsx`. The only real work is the name list.

Everything below is a candidate for later, in rough order of value. The shared
pattern is "code or vector search finds candidates, Jev judges them".

**1. Rate how much a SKILL.md change matters.** Code computes the diff and
Jev scores it on levels (cosmetic, clarification, behavior change, trigger or
scope change), with Nouls riding along in the same request ("adds new shell
commands?", "starts handling credentials or network calls?", "removes a
capability?"). The dashboard feed can then demote typo fixes and surface quiet
behavior changes, which is PRODUCT.md's "Earn every alert" applied to body
edits. Today `change-feed.tsx` explains description changes but says nothing
about what a body edit did. Jev can also pick the single most significant hunk
from code-split candidates, so the feed shows "what changed" without generating
text.

**2. "Describe what you need" search.** A submitted-sentence mode, separate
from the search-as-you-type box: embed the query, take the top ~50 from the
`by_embedding` vector index, then one Jev request reranks them and answers
whether any of them fits at all. Saying "nothing in the catalog does this" is
the part vector search can't do. Needs a server path (Typesense is
browser-direct today) and a `rateLimits.ts` entry. Closest reference is
TypeSafe's skill-suggestion cookbook, which ranks a 182-skill roster this way.
Related but separate: Typesense hybrid (keyword + vector) search in the main
box, which needs no Jev but does need query embeddings, and our stored vectors
are Voyage, so either a server hop per query or a switch of embedding model.

**3. Rerank repo matches.** `recommendations.ts` scores the top 250 by
`vectorScore x packageMultiplier x popMultiplier`, where the package bonus is a
plain substring hit. Replace or supplement that with a Jev Noul per candidate
("would this skill be useful in this repo?", state = the fingerprint), and a
Choice over the repo's own package list plus "none" to give each result a
verified "matched because of X". That would make `matchedPackages` worth
showing (see "Match repo: deferred features"). Cached per repo, so cheap.

**4. Bundle trigger check.** Agents pick skills from descriptions alone, so
two skills in a bundle with colliding descriptions make the agent load the
wrong one. For each skill, give Jev the opening of its body and a Choice over
the bundle's descriptions; if it picks a different skill, flag the pair. Add a
Noul for "does this description match what the body tells the agent to do?".
Bundle-sized, so it does not reopen the catalog-scale dedup that was cut above.
Least certain of the four; test whether Jev reads collisions reliably before
building UI. Overlaps with "Author tools" (#4 in the embedding list).

Considered and not recommended:

- **Security second opinion next to the external audits.** Adversarial content
  is Jev's documented weak spot, and a malicious SKILL.md is adversarial by
  definition. At most a "worth reading" hint, never a verdict.
- **Quality scores behind sort sliders.** Cheap to produce, but an AI-judged
  ranking of other people's work reads as arbitrary and is hard to defend to a
  publisher who disagrees.

### Focus rings fail the 3:1 contrast threshold app-wide (design decision)

Measured Jul 2026 while fixing a disabled-button focus ring, then re-measured
against every surface token after a reviewer pointed out the first pass had only
checked one backdrop. `app/globals.css`'s global
`outline-color: color-mix(in oklab, var(--color-ring) 50%, transparent)` against
`--ring: oklch(0.55 0.2 250)`, per surface 1→5:

    alpha 0.50 (today)  light  2.03 2.07 2.10 2.10 2.10
                        dark   1.82 1.78 1.72 1.65 1.57
    alpha 1.00          light  4.35 4.54 4.74 4.74 4.74   all pass
                        dark   3.78 3.52 3.24 2.95 2.67   surfaces 4-5 STILL FAIL

WCAG 2.2 asks 3:1 for non-text indicators, so every focus ring in the app is under
it today. **Dropping the 50% mix is NOT sufficient on its own** — an earlier version
of this entry said it was, having checked only `--surface-1`. Dark needs a lighter
`--ring` as well, because the dark surfaces climb to `oklch(0.321)` while the ring
sits at `0.55`.

Not done here because it changes how focus looks on **every** focusable element in
the app, which is a visual-identity call rather than a side effect of a backend
branch. User's decision (Jul 2026): its own branch, with eyes on it.

Note the disabled+focused case is already handled — `src/components/ui/cubby-ui/button.tsx`
uses full ring alpha under `data-disabled` to compensate for `opacity-60`, since CSS
opacity dims the outline too.

The measurements behind that, recorded here because the comment carrying them lived
above a cva that a registry refresh replaced, and `button.tsx` is vendored so the next
one would take it again: CSS `opacity` dims the outline too, so a disabled+focused
button rendered its `/50` ring at 0.5 × 0.6 ≈ 0.3 alpha — 1.53:1 on light, 1.35:1 on
dark. Full alpha under the same dimming gives 2.44:1 and 2.16:1, i.e. slightly _more_
visible than an ordinary focus ring, which is the right way round for the one state
where you most need to find focus. `data-disabled:focus-visible:outline-ring` (no
`/50`) is therefore deliberate, not a typo — do not "normalise" it. Residual and not
from this: the ordinary `/50` ring is itself 2.08:1 / 1.83:1, under the 3:1 non-text
threshold, app-wide. That is the part this entry is about.

**Add the header pill's `--chrome` surface to that table when the branch runs
(Aug 2026).** The table above measures `--surface-1`…`-5`; the pill introduced a
sixth backdrop that none of those numbers cover. Measured on it: `outline-ring/60`
is **2.2:1 light / 1.9:1 dark** — the same shortfall, on the one surface where the
ring sits against a near-black fill instead of the page. A pill-scoped fix was
built and measured at **17.07:1 light / 11.73:1 dark** (`--chrome-ring:
var(--chrome-foreground)`, i.e. a near-white ring) and then reverted on the user's
call, because a ring that only looks right inside the pill is a worse end state
than one wrong ring everywhere. Those two numbers are the point of this note: the
app-wide fix has to work on the chrome surface too, and the near-white value is
known to clear it.

### Switch: unchecked track is ~1.2:1 in light mode (design decision)

Sibling of the focus-ring entry above, same shape: a measured, accepted 1.4.11
shortfall parked for a design pass rather than fixed in a component branch.

`src/components/ui/cubby-ui/switch/switch.tsx` sets the light unchecked track to
`--switch-track: oklch(0 0 0 / 8%)`. Over a white surface (light `--surface-3`
through `--surface-8` are all `oklch(1 0 0)`) that composites to roughly
`rgb(235,235,235)` — about **1.2:1** against the surface, and the white thumb
sits at about **1.2:1** against the track. WCAG 2.2 SC 1.4.11 asks 3:1 for the
parts of a control needed to identify its state; both the boundary and the state
indicator are under it. Dark mode is fine (20% white overlay, thumb/track ≈ 8:1),
so this is light-only. Reachable at `save-bundle-dialog.tsx` (Public toggle, on a
Dialog) and `catalog-controls.tsx`'s mobile filter sheet.

**Not a regression** — the predecessor component used `bg-input-elevated`, and
light `--input-elevated` is the identical `oklch(0 0 0 / 8%)`. Inherited, not
introduced. The thumb's drop shadow, which is the only remaining separation cue,
was thinned in a registry refresh and has been restored to
`0 1px 2px 0 oklch(0.18 0 0 / 0.15)`.

The fix is raising light `--switch-track` toward `oklch(0 0 0 / 22%)` (≈3:1
against white), or giving the track a 1px border to carry the boundary. Deferred
because it repaints every switch in the app in light mode — a visual-identity
call, like the focus rings, not a side effect of a component update.

### Scope toggle: Official's on/off cue is hue-only in dark (design decision)

Third sibling of the two entries above, same shape: a measured 1.4.11 shortfall
parked rather than fixed in a feature branch.

The home search composer's two scope toggles are icon-only on a fine pointer
(`src/components/skill-composer.tsx`, `SCOPE_OPTIONS`). Official's pressed state is
carried by the icon colour plus the toggle's pressed plate. Measured Aug 2026,
on vs off:

    icon, light  --primary vs --muted-foreground          1.55:1
    icon, dark   --info-foreground vs --muted-foreground  1.04:1
    pressed plate, dark  --surface-selected over --muted  1.36:1

Light is a visible step. Dark is not: the icon pair is effectively the same
brightness, so state there rests on the 1.36:1 plate alone, and DESIGN.md §8 says
state is never colour alone. The Descriptions cell is fine, it swaps to
`--foreground` (2:1 in dark).

**No blue can fix the dark case.** Blue contributes 0.0722 of relative luminance,
so any saturated blue lands near a mid grey no matter which token is chosen. The
lever is the pressed plate, not the icon colour: `--tgl-bg-selected` would need to
reach roughly `oklch(0.42)` in dark for 3:1 against the `--muted` track, against
about `oklch(0.31)` today.

A stroke-weight cue (pressed icons at `strokeWidth` 3) was built and measured to
survive greyscale, then reverted on the user's call (Aug 2026) because of how it
looked. Deferred because raising the selected plate repaints every attached
ToggleGroup in the app, which is the same visual-identity call as the two entries
above, not a side effect of one composer branch.

### Parked from the skill-page-redesign review (Aug 2026)

One call made deliberately during that branch's review rounds, declined for a
reason about scope rather than merit. Recorded here because the review file
itself is under `reviews/`, which is git-ignored — the reasoning would disappear
at merge otherwise. (The other two shipped: `format:check` is wired into
`pnpm check` as of #73, and the skip link landed after it.)

### Parked from the skip-link / landmark review (Aug 2026)

Three findings from that branch's panel review, deferred with reasons. The rest
were fixed in the branch.

- **Eighteen near-identical page width wrappers.** `mx-auto max-w-{2,4,6,7}xl px-4
pt-{12,16,20,24} pb-{20,24}`, copy-pasted across every route, with drift
  already in it — the padding varies by no stated rule. Now that
  `(main)/layout.tsx` owns the landmark, the only per-page concern left is
  essentially the width, so a `PageContainer` taking a width token would express
  it. Deferred because it touches every route in the app for zero user-visible
  change, and the branch that surfaced it was about landmarks; the two shouldn't
  ride together. The genuine exceptions to preserve: home has no vertical
  padding, `not-found` uses `pt-24`.

- **`(auth)` still uses the per-page landmark arrangement that `(main)` just
  abandoned.** `AuthFrame` supplies `<main>` for the pages and
  `(auth)/error.tsx` supplies its own when the boundary replaces it — exactly
  the "a route can be missed" shape the `(main)` consolidation was argued
  against. A new `(auth)` route that doesn't use `AuthFrame` reproduces the
  `/[org]` bug. The fix is hoisting the landmark into `(auth)/layout.tsx`, but
  it has to absorb `AuthFrame`'s `min-h-screen flex-col` column too, since its
  `<main className="flex flex-1 …">` depends on being a flex child of it. That
  is a restructure of the sign-in surface, which wants its own change and real
  browser testing of a flow CI doesn't cover. `e2e/landmarks.spec.ts` asserts
  one visible `<main>` on `/sign-in` in the meantime, so a regression is caught
  even though the arrangement is unchanged.

- **Deeply unmatched URLs get no app chrome at all.** Measured: `/a/b/c/d`
  returns 404 with Next's built-in page — no header, no `<main>`, no skip link,
  no route back into the app. `app/(main)/not-found.tsx` only covers URLs that
  match a `(main)` route and then call `notFound()` (e.g. `/nope-not-an-org`,
  which renders correctly inside the layout). Per
  `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/not-found.md`,
  a **root** `app/not-found.tsx` or `app/global-not-found.tsx` is what handles
  unmatched URLs app-wide. Pre-existing, not caused by the landmark work — but
  that work is what makes "exactly one `<main>`, everywhere" a stated invariant,
  so the exception is newly worth naming. Fixing it means deciding what a global
  404 should look like and how much of the header to duplicate outside
  `(main)/layout.tsx`, which is a product call.

### Public add-skill: moderation / report queue

The public add flow (`/add`, search empty-state) lets any signed-in user add a
GitHub-only skill. Abuse is bounded by hard validation (must be a real repo with
a resolvable SKILL.md), the free-tier cap (`maxGitHubOnlyAdds`), leaderboard
exclusion, the add-flow rate limits (`convex/rateLimits.ts`), and `addedBy`
attribution for targeted removal. Until skills.sh lists them, GitHub-only skills
are also kept out of the sitemap (`listSitemapEntries`) and marked `noindex`
(`skillTabMetadata`), so a throwaway repo gets no search traffic from being
added (Sep 2026). They stay in in-app search on purpose. Not yet built: a
report affordance on skill pages + an admin moderation view keyed on `addedBy`
(e.g. list a user's adds, bulk-remove). Build when the first abuse actually shows
up — attribution is already in place to support it.

### Add-skill: repo-root URL should offer a skill picker

`/dev/add-skill` accepts GitHub deep links (tree/blob/raw, slug derived from
the URL tail — `src/lib/parse-skill-input.ts`), but a bare repo URL
(`github.com/owner/repo`) has no slug to derive and errors with guidance.
The nicer flow: recognize the repo-root case, list every SKILL.md the repo
contains (the `githubOnly.ts` resolver already walks the tree and collects
candidates), and let the admin pick one. Real feature, not a parse fix —
needs a picker UI state in the form and a "list skills in repo" action.
Admin-only surface, so build it when the guidance error actually annoys.

### Tighten SKILL.md slug matching to whole-word prefixes

`convex/lib/skillMatch.ts` (`matchesSkillId`) is now the single home of the
frontmatter-name-to-slug rule used by both discovery (`skills.ts`) and the
GitHub-only resolver (`githubOnly.ts`). The rule is deliberately loose: bare
`kebab.startsWith(skillId)` has no word boundary, so slug `test` matches a file
named "Testing Library Helper" (`testing-library-helper`). The tightening is
`kebab === skillId || kebab.startsWith(skillId + "-")` — whole-word prefix only.

Deferred from the GitHub-only PR (Jul 2026) because it changes matching
behavior for the entire existing catalog's discovery pipeline, not just the new
feature — it needs its own change with a look at whether any currently-matched
skill would unbind. When done, it's a one-line edit in `matchesSkillId`.

Scope note (Jul 2026): this is now **discovery-only**. The GitHub-only add moved
off this function to `matchesSkillIdExactly`, because it invents a permanent slug
rather than finding the file behind one skills.sh already assigned. The old
warning about never tightening one caller without the others no longer applies to
that caller. What still holds is the direction rule: the preview may be stricter
than discovery, never looser.

What that does and does not change about the value here. It no longer guards a
row's **identity**, which is what made this urgent: a bad match can no longer
write a permanent, unrepairable slug. It still guards a row's **content** —
discovery calls `updateSkillMdUrls` on a match (`skills.ts`), so a wrong guess
binds the wrong file and the content pipeline serves that body. Repairable
(tighten, re-run discovery, the row rebinds) but a live, visible bug. So: still
worth doing, no longer urgent-shaped. Don't read the demotion as "harmless".

### Per-skill cache tags, then gate the content-chain ping

**Built Dec 7 2026, not yet deployed** (plans/010-skill-page-cache.md Parts A
and B). Install counts now load live in the browser, each skill page has its
own tag, and a Convex queue clears only changed pages. That resolves the
"install counts up to a week stale" objection below, and replaces the
"publish owed" retry. Kept as history.

**Sequence, decided Aug 2026 — read this before the argument below.**

1. **Per-skill tags** (`cacheTag("skill:" + source + "/" + skillId)`), plus
   batch-tag support in `/api/revalidate`.
2. **A "publish owed" retry** for a ping that fails, or the confidence that a
   per-skill ping is cheap enough to just retry. See "A second dependent".
3. **The gate** — ping only when content actually changed.

The gate is last because it banks nothing before step 1, for the reason set out
under "Why the obvious gate isn't worth building": a catalog-wide gate only
suppresses the ping on a day when NOT ONE skill in ~16k changed.

This ordering is recorded here because the entry used to state it twice and
disagree with itself — "per-skill tags are the prerequisite … which is why they
lead this entry now" against "sequence it after the gate, not before", both
written in the same commit (`8faa192`, PR #65), so neither superseded the other.
The prerequisite argument is the one the entry actually supports, so it wins and
the title now matches it. If you come to disagree, change this block rather than
adding a third opinion further down.

Updated Aug 2026, after the cadence split (PR #65). The tags are now
`skill-sync` (install counts, ranks, snapshots, versions, copies) and
`skill-content` (the skill row) — see `src/lib/skill-cache.ts`. Both are still
all-or-nothing across the catalog: every skill's entry carries the same two
strings, so one ping invalidates all ~16k. There is no way to refresh a single
skill.

**The concrete problem left.** `markStaleContent` chains into
`backfillDiscoverUrls` unconditionally, and both content terminals
(`backfillFetchContent`, `fetchSkillDetailBatch`) schedule
`internal.skills.publishSkillUpdate` with no "did we actually write content"
gate. So `skill-content` is pinged ~4 times every morning even on a day when no
SKILL.md changed, which is exactly what the split was supposed to stop. Until
this is gated, `loadSkill`'s `cacheLife("weeks")` is doing the real work and the
content tag is contributing little on the daily path.

**Why the obvious gate isn't worth building.** Detecting the change is not the
problem: `updateDescription` already returns a transactional `changed` flag,
`skillVersions` carries a `by_changedAt` index (schema.ts:507), and
`skillSummaries.contentUpdatedAt` mirrors "last time the file actually moved".
Any of those answers "did content change since X" in one indexed lookup.

The problem is that the tag is catalog-wide. A global gate suppresses the ping
only on a day when NOT ONE skill in ~16k changed its SKILL.md — and this app's
headline feature is a change feed of exactly those events, so such days are
close to nonexistent. Building it would be ~20 lines that fire anyway. Per-skill
tags are the prerequisite that makes any freshness check meaningful — which is
the whole reason for the sequence at the top.

Note the sync path already does the gated thing where it can: `upsertSkillsBatch`
returns a `contentFieldChanges` count and `syncSkills` pings `skill-content` only when
it's non-zero. The content chain is harder only because of the scheduling shape.

**A second dependent, added Aug 2026.** The add path now publishes a user-added
row's first content from inside the write's own transaction
(`skills.publishFirstUserAddedContent`), so a dropped publish can no longer come
from the action dying between the commit and the schedule. What it can still
come from is the ping itself failing — `revalidateSiteTag` swallows errors and
never retries. Today the ungated daily ping quietly covers that within 24h. Gate
it and the recovery window becomes `loadSkill`'s `cacheLife("weeks")`, i.e. a
freshly added skill can show an install count over an empty body for up to 7
days with nothing recording that a publish was owed. So this entry now needs a
per-row "publish owed" retry (or a per-skill tag to ping cheaply) BEFORE the
gate, not merely alongside it.

**Already tried and reverted (Aug 2026): a third `skill-audit` tag.** The idea
was to move `loadAudits` off its 24h timer onto a weekly life plus a tag pinged
by the audit chain. It banks nothing, for the reason above applied one level
down: the chain's publish gate is a single OR over the whole day's drain
(~1.3k skills), and `auditsChanged` counts a provider re-stamping `auditedAt`
under an identical verdict — so the gate fires most days and the entry gets
expired daily anyway, exactly as the timer did. It also traded a guaranteed 24h
self-heal for a best-effort ping whose only signal lived in scheduler args, and
moved `expire` from 7 to 30 days on a security surface. The full reasoning is at
the loader in src/components/skill-detail-page.tsx. Do not retry it before per-skill
tags exist — the same global-gate arithmetic sinks any per-tag variant.

Per-skill tags (`cacheTag("skill:" + source + "/" + skillId)`) are the fuller fix
and would let the content step ping only what it touched. One caveat that does NOT
change the sequence at the top, but does bound what step 1 buys: they do not help
the daily `skill-sync` ping, because `syncSkills` walks the entire leaderboard and
legitimately moves nearly every install count, so "only the skills that changed"
is "all of them". (Batch-tag support in `/api/revalidate` is step 1's own scope,
not a bound on it — see the sequence above.)

**Measured Oct 2026, and why it stays parked.** About 665 skills a day get a
real SKILL.md change (~4% of the catalog), so per-skill content tags would be
cheap. But crawlers revisit a given skill page only every ~3-5 days (10-25%
day-to-day overlap; ~22k distinct pages in 3 days), and skill entries use
`cacheLife("days")`, so the entry has usually expired before the next visit
anyway. Per-skill tags only save writes when paired with a much longer
lifetime for count-only changes (~a week), estimated at 40-50% fewer writes
on deploy-free days, about $8-10/mo. **Install counts going up to a week stale
was rejected as a deal breaker.** The only way to get both is loading counts
live on the client, which touches the header, Stats chart, sparkline and
every catalog row, and makes the page change after load. Not worth it for
$8-10/mo. Note that deploys reset the cache too: on deploy days, first
renders after the deploy, not tag clears, were ~85% of writes.

Fine meanwhile: invalidation only _marks_ entries stale, so a page rebuilds when
someone visits it. Cost is bounded by traffic, not by the catalog.

Context: this came out of fixing the content-publish ordering (Jul 2026). The content
pipeline previously never pinged the tag itself; publishing relied on `reconcile`'s
07:00 ping, which is gated on `refreshed > 0` and fires at a fixed hour rather than
when content is ready. `backfillFetchContent` and `fetchSkillDetailBatch` now ping
`internal.skills.publishSkillUpdate` at their terminals.

### Forgot password: shipped, and one correction to keep (Sep 2026)

Built as `/sign-in/reset`. The spec that used to live here was accurate about
the four-call sequence and about which primitives to reuse, and wrong about one
thing that is worth keeping written down:

**`signIn.resetPasswordMfa` does not exist.** The old note cited
`signInFuture.d.ts:470` for it; that line is the closing brace of
`resetPasswordEmailCode`. The only `resetPasswordMfa` in `@clerk/shared` is a
key in `localization.d.ts`, which types the strings for Clerk's PREBUILT
components and has no runtime surface on the actions API. The post-reset second
factor goes through the ordinary `signIn.mfa` surface instead, the same one
`sign-in-form.tsx` uses for Client Trust. The lesson generalises: a symbol found
by grepping a `.d.ts` is not necessarily on the surface you are calling.

### Sign-in second factor: real MFA (future)

Today `submit`'s second-factor branch handles Clerk's `email_code` factor ONLY,
which is all this app produces (new-device Client Trust verification). There's no
MFA-setup UI, so no authenticator / SMS / backup factors exist. If real
user-configurable MFA is ever added (a Clerk dashboard setting + a management
surface), the branch in `src/components/auth/sign-in-form.tsx` must also handle
`totp` / `phone_code` / backup codes (verify methods already exist on
`signIn.mfa`).

### Auth OTP: shared-code-field reset refactor (deferred, low-value)

The four OTP surfaces share `src/components/auth/code-field.tsx`, but each form still
hand-lists its Activity-reset fields; a single reducer/reset would make forgetting
one impossible. Left as a state-management refactor of working auth forms for a
maintainability-only payoff — not worth the risk now.

### Match repo: cold-load delay before repo suggestions appear

The issue (noticed Jul 2026, dev + will persist smaller in prod): on a cold
reload of `/?mode=repo` as a connected Pro user, the repo suggestions take
several seconds to exist — clicking the input early opens nothing (the
popup markup isn't rendered until `repos.length > 0`), and the empty state
visibly steps through "(nothing)" → "Loading your repositories…" →
"GitHub connected — N repos". Root cause is a serial startup chain: Clerk
boot → Convex JWT handshake → plan query → only then `listMyRepos`, which
is itself slow (Clerk Backend API for the token + GitHub `/user/repos`,
~1–2s). A reload wipes TanStack Query's in-memory cache, so every cold
load pays the whole chain again.

Patched (Jul 2026, `src/hooks/use-my-repos.ts`): the query no longer waits for
the plan round trip — it fires as soon as Convex auth is ready + the
connection looks usable client-side, mirroring analyzeRepo's optimistic
`canFetch` ("server is the authoritative gate"); a free user's
`PRO_REQUIRED` rejection is filtered out of `reposError`. This removes one
serialized round trip but NOT the Clerk-boot or action latency.

Better solution to actually build: **persist the repo list across
reloads** — TanStack Query's persister (`@tanstack/query-persist-client` +
localStorage/IDB) scoped to the `["github","myRepos",userId]` key, so a
reload renders last session's list instantly (popup usable immediately)
while the fetch revalidates in the background. Repo lists change rarely;
minutes-stale is fine. Alternatives considered: server-side caching of the
repo list in Convex was rejected in the feature design (no persistence of
GitHub-derived per-user data beyond the analysis caches); shaving the
action itself (parallelize Clerk+GitHub calls) doesn't help because the
token IS the input to the GitHub call.

### Match repo: watch the two-press Esc in repo mode

With repo suggestions (Jul 2026), Esc in repo mode is staged: first press
closes the suggestion popup (Base UI), second press on an empty input exits
to search mode. Implemented via `suggestionsOpenRef` + `onOpenChange` in
`src/components/skill-composer.tsx` (a `defaultPrevented` check can't observe
Base UI's document-level dismissal). This is the standard combobox-in-
container idiom (VS Code quick-open etc.) — keep unless real usage shows the
two-press flow surprising people. If Esc-to-exit is ever dropped, delete the
whole apparatus with it: the mode-exit branch, the ref, and the
`onOpenChange` prop (Base UI closes its own popup without us).

### Match repo: GitHub App migration (read-only, per-repo consent)

The GitHub connect flow (Jul 2026) uses a GitHub **OAuth App** via Clerk's
social connection, which forces the classic `repo` scope for private access —
GitHub's consent screen honestly calls it "full control of private
repositories" (read+write; no read-only OAuth scope exists). The better
mechanism is a GitHub **App**: fine-grained read-only "Contents" permission,
and users pick which repos to grant during installation. Costs that keep it
parked: a separate install-then-authorize flow, expiring user-to-server
tokens, repo listing via the installations API instead of `/user/repos`, and
it doesn't drop into Clerk's social-connection plumbing that sign-in,
settings, and the picker all ride on. Revisit only if users measurably balk
at the consent screen (drop-off between clicking Connect and completing
authorization).

### Match repo: free allowances (phase 2 of the paywall)

Shipped (Sep 2026): repo match is no longer Pro-only. The policy is
`repoMatchMeter` in `src/lib/repo-match.ts`, the one predicate the server gate and
the client both call:

- **Pro:** unlimited. The GitHub repo picker (`listMyRepos`) stays Pro-only.
- **Signed-in free:** 5 distinct repos per UTC calendar month
  (`FREE_MONTHLY_REPOS`), in `convex/repoMatchQuota.ts`. Counted at request
  time whether or not the result was cached, so "3 of 5 used" is predictable.
  Re-running a counted repo is free, and a run that comes back with an error
  is refunded. One row per account, reset in place on the first request of a
  new month, so there is no cleanup cron.
- **Signed out:** 3 successful fresh analyses per visitor
  (`ANON_DAILY_ANALYSES`), a token bucket refilling over a day
  (`repoAnalysisAnonymous` in `convex/rateLimits.ts`), checked before the run
  and charged after it. Cache hits and errors are free.
- **Misses, both meters:** an errored run costs no allowance, so every fresh
  attempt by a free account or signed-out visitor also pays into
  `repoAnalysisDaily` (20 a day), which is what keeps typo refunds from
  making nonexistent repos free to probe on the shared GitHub token. Metered per IP (IPv6 by /64),
  which only the site can see, so these runs go through the
  `analyzeRepoSignedOut` server action (`app/(main)/actions.ts`): BotID check,
  HMAC the IP into a visitor key, then `recommendations.analyzeRepoAnonymous`
  with the shared `REPO_MATCH_SECRET`. `analyzeRepo` refuses signed-out
  non-demo calls so the limit can't be skipped by calling Convex directly.
- **Demo repo:** always free for everyone.

Loose ends worth knowing about:

- Hashed visitor IPs live in the rate limiter's rows, which a daily cron
  (`rateLimits.pruneStale`) deletes once they are a week old. The privacy
  page promises that; keep the two in step if either changes.
- Watch whether the signed-out allowance converts to sign-ups. If it is
  mostly scripted traffic that BotID lets through, lower it or drop it back
  to demo-only before touching the signed-in allowance.

### Match repo: deferred features (recents, match counts)

Shipped (Jul 2026): repo mode morphs the composer card in place — the composer
is a single input row + chin (no separate control row anymore; filter toggles
sit inside the input, sort lives in the chin), Analyze inline in the input row
(URL-bar pattern), chin persists with the mode switch in its right corner
("Match repo →" enters, "← Search skills" exits), repo-shaped query
carry-over, Esc-to-exit, and repo-result narrowing (Official toggle +
Best match / Most installed).

Shipped (Jul 2026): **Connect GitHub + repo picker with private-repo
analysis.** Clerk-based (no separate OAuth app): the picker in the repo empty
state (`src/components/repo-picker.tsx`) connects via
`user.createExternalAccount({ strategy: "oauth_github", additionalScopes: ["repo"] })`
(or `reauthorize` when GitHub was the sign-in provider), `listMyRepos` in
`convex/githubAccount.ts` pulls the token from Clerk's Backend API
(`convex/lib/clerkGithub.ts`, needs `CLERK_SECRET_KEY` in Convex env) and
lists the user's repos, and `analyzeRepo` retries private repos with the user
token under user-scoped (`user_…:owner/repo`) cache keys so private
fingerprints never enter the global cache. Requires custom GitHub OAuth
credentials on the Clerk GitHub connection (extra scopes don't work on
Clerk's shared dev credentials).

Still to build, independent of container:

- **RECENT** list of previously analyzed repos with match counts
  (e.g. `joncoronel/skillbundle · 42 matches`). Its slot is marked in
  `RepoMatchEmptyState` between the picker and the example button.
- Free users see the recents area replaced by the Pro upsell.

Container decision, updated Jul 2026: the original vision (Paper artboard "F")
put these in a **popover on the button** — but that was designed when repo mode
was a clunky separate toolbar worth avoiding. Now that the mode is a pleasant
in-place morph, the current lean is to build them **inside repo mode**: the
repo empty state under the input is the natural home for RECENT + Connect
GitHub (replacing the single example button). The popover only earns its keep
if we ever want repo-as-chip **composing with** search (filters/sort applying
to repo matches at the same time, `⚡ skillbundle ✕` chip) — treat that as a
separate product question, not the default plan.

Why deferred: needs backend that doesn't exist yet — per-user history of
analyzed repos, stored match counts per repo, and GitHub OAuth.

Small parked idea (Jul 2026): analyzeRepo already returns `matchedPackages`
per recommendation group (lexical package overlaps) but nothing renders it —
per-row "matches react" notes were tried and cut as noise. Its natural home
is the skill detail sheet, where a clicked row has room to explain "why this
matched your repo" properly.

### Home-list chips

- **Reconsider the row-level chips** as part of a list redesign.
  - The **fetch-warning** signal (now the unified `SkillStatusBadge` via
    `deriveSkillStatus({ hasContentFetchError })` in `src/components/skill-card.tsx`) has real
    protective value — it warns before a user copies a broken install command. Lean: keep
    (restyle is fine).
  - The **"N copies"** chip (`CopiesBadge` in `src/components/skill-card.tsx`) is informational
    and the easiest to cut from dense rows. Lean: remove from rows, keep only on the detail
    page.

## Local cubby-ui divergences (re-apply after `shadcn add @cubby-ui/all`)

`components/ui/cubby-ui/**` is vendored, so a registry add overwrites local
edits silently. Keep this list to exactly what is still local — everything that
gets upstreamed should be deleted from it, or the list becomes a to-do nobody
trusts.

**Currently three entries.** An earlier round of this list had nine; the other eight
were fixed upstream in cubby-ui and came back in the next `shadcn add`, which is
the outcome to aim for. That round is worth copying: the Switch's `squash`
variant, CopyButton's `display: contents` wrapper and the `sr-only` removal from
Button all landed upstream in better shape than the local patch had them.

- **`drawer/drawer.css` — the horizontal-drawer scroll rules are deleted.**
  Upstream anchors them on the document root with
  `html:has([data-slot="drawer-viewport"][data-direction="left"|"right"])`. An
  `:has()` on `html` makes the engine re-check the root on every DOM mutation
  anywhere in the document, so it is charged to every page that imports the
  drawer whether or not one is open — and the rules are never unloaded, so one
  visit to a route with a drawer taxes every later route in the tab. Measured
  against the install chart: handler p90 4.5ms to 5.3ms, frame p90 12.6ms to
  16.6ms, with no drawer open. **Re-apply by deleting the two `html:has(...)`
  blocks.** Nothing replaces them: `drawer.tsx` already puts
  `overscroll-x-none` and `overflow-y-hidden` on that same viewport for
  horizontal directions, so a rescoped rule would only have added
  `overscroll-behavior-y: none` to an axis that cannot scroll. What goes with
  them is hiding the PAGE scrollbar while a horizontal drawer is open; nothing
  here uses `direction="left"|"right"`. Worth upstreaming: the intent is to stop
  scroll chaining out of the drawer, which the component already does on the
  scrolling element.

- **`transition-panel.tsx` — `@starting-style` is gated on `hasActivated`, not
  on a mount effect.** Upstream holds a separate `mounted` flag, flipped in a
  `useEffect` deferred through one `requestAnimationFrame`. That defers around
  the problem rather than removing it: React flushes pending passive effects
  synchronously when another update arrives first, so the `starting:` classes
  can be added before the browser has resolved style for the just-committed
  subtree, and `@starting-style` still applies — a panel that mounts
  mid-session (behind Suspense, or gated on data) plays its entrance once.
  `hasActivated` is already computed two lines up, already documented as "the
  first swap flips it permanently", and is the exact condition the starting
  styles exist for: a view only goes `display: none` to displayed when
  `activeKey` moves. Deriving it during render puts the flag in the same commit
  as the `display` change, so there is no paint timing to schedule around.
  **Re-apply by deleting the `mounted` state and its effect, and passing
  `hasActivated` through the context in its place** (the context field and the
  two `TransitionPanelView` call sites are renamed to match). Verified only
  indirectly: nothing in this app renders `TransitionPanel`, so the measurement
  behind it is from `src/components/ui/cubby-ui/crossfade.tsx` (ours, not vendored
  — it just lives in that folder), which had the same bug in
  the same shape — `transitionstart` for `opacity`, `filter` and `translate`
  fired ~430ms into a `/settings` load, on both tabs, until the same change
  landed. Worth upstreaming; if it does, this entry goes away.

- **`button.tsx` — two default values.** `DEFAULT_LOADING_INDICATOR` and
  `DEFAULT_LOADING_LAYOUT`, both at the top of the file, both one line. The
  props they feed (`loadingIndicator`, `loadingLayout`) are implemented here and
  are meant to go upstream verbatim — see the proposal below. Once they land,
  re-applying this after a `shadcn add` is changing two literals rather than
  restructuring the component, and if cubby-ui ever grows a defaults provider it
  stops being a patch at all.

### Proposal for cubby-ui: consumer-owned loading visual and layout

Implemented locally in `src/components/ui/cubby-ui/button.tsx`; copy it up. Two
hardcoded decisions currently force a consumer to patch the vendored file, which
the next `shadcn add` reverts.

**1. `loadingIndicator?: React.ReactNode`.** Upstream hardcodes a spinning
HugeIcon. That is the correct default — a registry component cannot import a
consumer's component — but an app with its own loading idiom then shows two
different busy visuals depending on whether the busy thing is a button or a
field, and the only fix is editing the file.

Render it in the existing slot, inside the existing `aria-hidden` wrapper. **That
wrapper becomes part of the contract once this is a prop and should be
documented on it.** Loading indicators commonly ship their own `role="status"
aria-live`; inside a `<button>` such a region is pruned as presentational
anyway, so hiding it costs nothing and stops a consumer from unknowingly
creating a live region that never fires. `aria-busy` stays the announcement.

**2. `loadingLayout?: "overlay" | "inline"`, defaulting to `overlay`.** Today's
behaviour is `overlay`: content at `opacity-0`, indicator centred over it. Its
comment names the real benefit — the button never changes width. The cost is
that a consumer swapping in a pending label is writing text nobody can see; that
regressed five call sites in this app silently. The labels still reach screen
readers, since `opacity: 0` stays in the accessibility tree, which is exactly
why it is easy to ship without noticing.

`inline` gives the indicator an icon slot and leaves the label visible. It
replaces `leadingIcon` when there is one (no width change), otherwise sits after
the label and the button grows by the indicator's width — the honest trade for
keeping the label. Two details the implementation here already handles:
`iconLeft`/`iconRight` must be computed from the _resolved_ slots so the optical
padding follows the indicator, and icon-only sizes have no label to keep, so
there `inline` lets the indicator stand in for the children.

**Open question worth deciding alongside it.** A per-call-site prop still means
repeating `loadingIndicator={…}` at every button in an app with one house
indicator — this app has about ten. A `ButtonDefaults` provider, or an exported
defaults object the vendored file reads, would let an app set it once and retire
the patch entirely. Less conventional for a copy-in registry, so it may be worth
shipping the props first and seeing whether the repetition actually bites.

### Upstream to cubby-ui: three `tabs.tsx` motion bugs (Sep 2026)

Found reviewing the settings tabs. All three are in the vendored file, so none is
patched here — settings works around them at the call site
(`custom-settings-page.tsx`), which is where app taste belongs anyway. These are
bugs, not taste, and belong upstream.

1. **`TabsTrigger` hover makes an inactive tab fainter.**
   `hover:text-muted-foreground/75` (`:200`). Measured: resting
   `oklch(0.5 0.004 270)`, hovered the same colour at 75% alpha. Hover should
   move a reachable tab toward `text-foreground`, not away. The active tab is
   unaffected (`data-active` wins), so the whole effect is "the thing you can
   click dims when you point at it". Affects `skill-tabs.tsx` too.

2. **`TabsPanels`' height transition has no reduced-motion gate.**
   `has-[>_*_>_[data-ending-style]]:transition-[height]` (`:251`) while
   `TabsContent` carries `motion-reduce:transition-none` (`:291`). Under reduced
   motion the panel snaps and the container keeps sliding. Note for whoever
   fixes it: an unmarked `motion-reduce:transition-none` on the container does
   NOT work, because the `:has()` outranks a plain class — measured, the
   container still computed `transition-property: height`. The call-site
   workaround uses the `!` modifier.

3. **`activation-direction=none` slides the two panels through each other.**
   Starting `translate-y-3` and ending `translate-y-3` (`:289-290`), so the
   entering panel rises from below while the exiting one drops. Every
   directional case is correctly co-directional; the ending value here should be
   `-translate-y-3`. No consumer hits it today (settings passes
   `disableAnimation`, `skill-tabs.tsx` has no panels), so this one is cosmetic
   until someone uses the defaults.

Also stale in that file: `:276` says the fade scales "via `--fade-duration`" and
`:279` says the slide is "fixed 400ms". `--fade-duration` is read only by
`transition-panel.tsx`, and nothing in `TabsContent` is 400ms.

### Proposal for cubby-ui: one `MenuSwitchIndicator` instead of four copies

`dropdown-menu.tsx`, `context-menu.tsx`, `menubar.tsx` and `base-drawer.tsx` each
render a `SwitchVisual` inside their checkbox item when `indicator="switch"`. The
three menu implementations are identical except for the Base UI namespace they
pull the indicator from (`BaseMenu` vs `BaseContextMenu`) — same grid column,
same `keepMounted`, same four props, same comment.

They had already drifted once: `dropdown-menu.tsx` carried
`[--switch-press-squash:0px]` and the other two did not. That is now fixed
upstream and fixed _well_ — `squash` is a real variant on `switchVariants`, and
`SwitchVisual` defaults it to `false`, which is correct for every host where the
row owns the press. So the specific bug is gone; the duplication that produced it
is not.

The remaining cost is the prop surface. Each of the four flattens
`SwitchVisualProps` into `switchColor` / `switchShape` / `switchSize` /
`switchMotion`, so every future Switch variant is four edits in four files, and
`base-drawer.tsx` has already picked a different default (`switchSize = "sm"` vs
`"xs"`).

Proposed: one `MenuSwitchIndicator` exported from `switch/switch.tsx` or a
sibling, taking the switch options plus a `render` prop for the host's
`CheckboxItemIndicator`. Each menu file renders it and passes its own indicator
through `render`. Collapse the four flattened props into one
`switchProps?: Pick<SwitchVisualProps, "color" | "shape" | "size" | "motion">`.

Deferred locally rather than patched: these are vendored files, so the refactor
would be reverted by the next `shadcn add` while also making that update
conflict. This round proved the point — the local `[--switch-press-squash:0px]`
patches were wiped by the re-install, while the upstreamed `squash` variant came
back.

## Parked decisions (context lives elsewhere)

- **Baseline archive repairs — run and retired, Aug 2026.** The `isBaseline`
  write path produced two kinds of wrong row, both fixed at the source
  (`5f4d427` for baseline labels, `dcb61f5` for description claims), and both
  repaired by hand — the label half by an earlier inline one-shot (`6e12f16`),
  the description half by `convex/skillVersionsRepair.ts`, since deleted.
  Recorded here because the tooling that could re-answer these questions is
  gone:

  - `auditBaselineLabels`: 0 mislabeled of 13,247 baseline rows, `complete:
true` — that half had already been repaired by the earlier one-shot, so
    `repairBaselineLabels` patched nothing.
  - `auditBaselineDescriptionClaims`: 794 found of the same 13,247,
    `scanComplete: true`, newest offending row 2026-08-12 21:52 UTC.
    The fix reached master with `b8ddb90` at 2026-08-13 03:32 UTC and was
    deployed shortly after, so that row predates the fix by ~5h40m and the
    pre-flight's "is this still happening" check passed. Note the margin is
    thin and the window was quiet — the 06:00 UTC sync did not run inside it —
    so read it as "nothing wrote one after the fix landed", not as a long clean
    run. `repairBaselineDescriptionClaims` cleared them.
  - Verified against production AFTER the deletion, by an inline read-only
    query over the same predicates: 13,247 baseline rows, 0 description claims,
    0 mislabeled. That is the number to trust; the two above are what the
    tooling reported at the time.

  If either count is ever non-zero again, the write path has regressed —
  `convex/skillVersions.ts` derives all three fields from one `isBaseline`
  expression precisely so it cannot. Rebuild the audit from that expression
  before assuming the data is at fault.

- **Two refactors from PR #62's panel review (findings 32 and 14)** — both
  considered and declined, Aug 2026. Recorded so a re-run of the review does not
  re-propose them.

  _Collapse `openWithDiff` and `changeRange` in `src/components/skill-history-row.tsx`
  into one helper._ Fair when written, stale by the time it was weighed. The
  review saw two busy booleans, a cached fast path with its own rules, `warm`,
  `warmSoon`, a debounce timer, and a stale-guard token on only one of the two
  paths. Replacing hover prefetching with a click-time busy floor deleted most of
  that. What remains is ~20 lines each sharing about six lines of shape, differing
  in four ways: only the open path loads the renderer chunk and records failure,
  only the swap path carries the token guard, and they commit different things. A
  shared helper would need three flags to absorb that, which reads worse than the
  two straight-through functions. The related suggestions were declined too:
  deriving `Diff` from the module-scope binding swaps explicit state for an
  implicit dependency on `open` changing in the same tick, and splitting the
  newest row into its own component creates two components sharing most of their
  body to remove one prop's double duty.

  The behaviour is covered either way — `e2e/skill-history.spec.ts`, mutation-
  tested — so this is a taste call with a net under it, not a risk being carried.

  _Extract a shared listing shell across `/[org]`, `/[org]/[repo]` and
  `/site/[source]`._ The two things that could drift silently are already fixed:
  all four copies of the row-corner logic call `rowPositionClassName`, and the
  title scale lives in `src/lib/listing-styles.ts` so a skeleton cannot fall out of
  step with the `<h1>` it stands in for. What is left is duplication with no known
  defect, across three pages that are deliberately diverging. Weigh any revival
  against why `components/listing-page-loading.tsx` was deleted in that same PR:
  one shared skeleton for three pages produced shells matching none of them, and
  fallback fidelity was the property being fixed. Revisit only if a fourth listing
  page appears.

- **Re-slugging a mis-slugged GitHub-only row** — no repair tool, deliberately. Full
  context in `convex/githubOnlyAudit.ts`'s header (why there is a find button and no fix
  button) and `docs/skill-lifecycle.md`. Both paths that could write such a row are closed
  (`alias_unverifiable`, and `matchesSkillIdExactly` for partial names), and production
  audited clean Jul 2026 at zero. Only revisit if the audit card ever reports a mismatch.

- **Fast-delete for dead-but-installable skills ("Fix 2")** — deferred. Full context in
  `docs/skill-lifecycle.md` ("Dead-but-installable skills & the Fix 2 decision") and the
  `/dev` "Dead but installable" stat card. Only revisit if that count climbs.

- **Wheel zoom on the install chart (`zoomX`)** — built, measured, removed. TanStack
  Charts' `zoomX` works correctly on the chart's time scale (verified: 31 bars → 9 → 72,
  with the tick cadence adapting per zoom level), but it "captures wheel input only while
  the plot control is focused", so the wheel does nothing until you click the chart first.
  `ZoomXOptions` exposes no way to change that, and focusing its control on `pointerenter`
  does not work — the control (`rect[tabindex="-1"]`) is not in the DOM at hover time.
  It also cost interaction smoothness: with `zoomX` mounted, the tooltip and the bars'
  hover dim both went visibly laggy under real pointer input. Do not trust a synthetic
  probe to check this — one was written, sampled tooltip opacity across 25 moves spaced
  28ms apart, and reported no difference at all, because that input rate never provoked
  the per-event cost that a real mouse at 60-125Hz does. Verify by hand.

  Revisit if the library adds an option to capture the wheel on hover, and re-check the
  interaction cost by hand if so. The alternative, if it never does, is a custom wheel
  handler: the range is already two day indices, so widening and narrowing it is
  arithmetic and needs none of `zoomX`'s scale inversion — and it adds no per-event
  listener to the plot.

- **Widen the charts' history window past 90 days** — discussed Aug 2026, not done.
  `INSIGHTS_HISTORY_DAYS` (`convex/skills.ts`) is 90; both the install chart and the
  compare chart read that window. Raising it to 180 needs TWO coordinated changes, not
  a constant bump:

  1. `SNAPSHOT_RETENTION_DAYS` is also 180, and the wider retention exists so the daily
     prune never races the query at the window's edge. Setting the query window to 180
     removes that margin — the prune deletes day `today - 180` while the query asks for
     `>= today - 180`, so the oldest column winks in and out between loads. Raise
     retention above the window (270 restores a 90-day buffer) at roughly +50% snapshot
     rows.
  2. The install chart's bars stop being readable. Bar width is 80% of the smallest gap
     between points, and the plot spans 596 units: measured 6.81 at today's 71 points,
     5.36 at the 90 cap, and 2.66 with 0.67px gaps at 180 — the bars merge into a solid
     block, and `radius: 4` clamps to half-width so each becomes a lozenge. Full range
     would need a different bar treatment (or an area mark) at that density.

  The compare chart is lines only and needs neither change. The range control already
  makes a longer window cheap to look at, which is most of what raising it would buy.

- **OG cards moved to Open Runde. Reversed and done, Sep 2026.** This entry used to
  record the opposite: the cards stayed on Geist Sans, declined on value. Two of the
  three reasons were about SN Pro specifically and expired when the app changed face.

  - "Geist Sans and SN Pro are both geometric sans faces, so the difference at card
    scale is slight" — Open Runde is a rounded face, and the difference is not slight.
  - "Satori wants static ttf/otf/woff, SN Pro is a variable woff2, so this needs
    hand-cut instances somebody has to redo whenever the font moves" — Open Runde ships
    static instances, and `scripts/build-open-runde.py` cuts both the browser and the
    `ImageResponse` sets in one run, so nothing is hand-cut.

  The third reason still stands and the cards still set code in Geist Mono: matching the
  app's Google Sans Code needs a TTF that `next/font/google` never writes to disk. That
  is now the only face the cards do not share with the app, and it is the half nobody
  reads as brand.

  The side-effect check from the original entry held: `lib/og/*` is `server-only` and
  used only by the `opengraph-image` routes, the cards are CDN-cached, and
  `next.config.ts` traces `assets/og/**` as a glob, so the renamed files travel without
  a config change. The reads stay at module scope in `src/lib/og/fonts.ts` — that is what
  keeps those routes prerendering static.

### Duplicate DOM ids across the auth routes (Sep 2026)

Noticed while driving the reset flow in a browser, and **pre-existing** — not
introduced by it. Visit `/sign-up` then `/sign-in` in one session and the
document holds **two** `id="email"` inputs: Cache Components keeps the first
route mounted via React Activity, so both forms are in the DOM at once. A
Playwright `#email` locator fails strict mode on it, which is how it surfaced.

Both forms hard-code their field ids (`email`, `password`, `code`), so any two
co-mounted auth routes collide. Impact is low but real: duplicate ids are
invalid HTML, and `<label for>` / `aria-describedby` resolve to the first match
in document order, which may be the hidden route's field rather than the visible
one.

The reset flow sidesteps it deliberately — its fields are `reset-email` and
`new-password`, and its second-factor step is kept OUT of the `TransitionPanel`
precisely because `AuthCodeGroup` hard-codes `id="code"` and all panel views
stay mounted. The general fix is to prefix ids per form, or give
`AuthCodeGroup` an `id` prop; do it if the labels ever misbehave.

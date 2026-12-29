# TODO

A running list of things to build, ideas, and parked decisions — so they don't get
lost in chat. Not a committed roadmap; a scratchpad. Move items to a "Done" note or
delete them when shipped. Newest thinking near the top.

## Finish removing accounts (Dec 2026)

The code and the account tables are gone, on dev and production
(plans/011-remove-accounts.md). What is left is by hand, in any order.

**Not done yet, as of Dec 28 2026.** The privacy page already says the old
accounts "have been deleted", and that isn't true until the Clerk part is done. The
copies in Convex are gone: both deployments were deleted on Dec 28 2026.

- **Clerk:** delete every account except yours. Turn off sign-ups, the webhook,
  and any sign-in method you don't use.
- **Polar:** remove the webhook. Keep the organisation: it holds the payment
  records.
- **Unused secrets:** on the Workers, remove `CLERK_SECRET_KEY`. On GitHub, remove
  `E2E_CLERK_PUBLISHABLE_KEY`, `E2E_CLERK_SECRET_KEY` and `E2E_BUNDLE_ID`.

## Category tagging is paused: out of TypeSafe credits (Dec 2026)

No skill has been tagged since Dec 22 2026, when the credits ran out. Jonny may look
for a cheaper service. On Dec 26, 1,220 skills over the install floor were waiting, 79
of them with no categories at all. Nothing is lost: they stay queued, and tagging
carries on by itself once a key works.

- **Topping up:** about $0.0003 a skill (`shared/jev.ts`), so the queue is under
  $1. The bulk re-tag on Dec 18 to 22 was about 12,900 skills, or $4.
- **Switching service:** `categorizeSkill` in `shared/jev.ts` is the only code that
  talks to TypeSafe, and only the jobs Worker uses it (`jobs/src/tag-skills.ts`). A new one has to give
  a score from 0 to 1 for each category and one main category. Compare it with the
  tags stored now, since the cut-offs in `shared/categories.ts` were tuned for Jev,
  and re-tag everything after switching so all skills are judged alike.

## Embedding model: voyage-4-lite (Oct 2026)

Prod was moved to voyage-code-4 on Oct 21 (code-3's free tokens had run out),
and it made repo matching much worse. A bake-off on 1,600 prod skills chose
voyage-4-lite instead; the numbers are in the header of
`shared/embeddings.ts`.

The prod re-embed is done (Dec 2026). To embed everything again, set
`needs_embedding = 1` on every listed skill in D1. The next daily sync does the
ones over the install floor (`jobs/src/embed-skills.ts`).

**Watch voyage-4-lite's free tokens.** 130M of 200M were used by Dec 6, well
past the ~50M the re-embed was estimated at. Check how fast the daily embedding
chain is spending the rest before it starts costing money.

### Still open

- **Spot-check real repo matches after the re-embed.** The bake-off used three
  hand-written fingerprints. Real ones also carry topics and a README excerpt.
  The re-embed is done, so run a few real repos through the matcher.
- **Watch the daily refresh keep up with the catalog.** skills.sh lists at most
  100,000 skills, and a few hundred a day fall off the end. The daily sync asks for
  those one by one (`jobs/src/refresh-unseen.ts`). A normal day needs about 18,000
  calls and the limit is 25,000 (`MAX_REFRESH_PER_RUN`), measured with about 70,000
  skills off the list on Dec 26 2026. Raise it before the need reaches it, or some
  skills wait longer than a week for a new count.

## Launch checklist — Sep 2026

What is left before a public launch. Shipped items are deleted from this list,
not ticked, so what remains here is what remains to do.

### Should do before announcing

- **Search Console: done. Bing: still to do.** The property is verified and
  `sitemap.xml` submitted, reporting ~18.6k discovered pages (Sep 2026). Bing is
  a one-step "Import from Google Search Console" at bing.com/webmasters, which
  copies both the verification and the sitemap.
  Reading the reports later: "Discovered/Crawled - currently not indexed" in
  bulk is expected at this catalog size and is not a defect. The number worth
  watching is **Soft 404**. Since the move to TanStack Start a missing catalog
  page answers a real 404 (its loader throws `notFound()`), where the Next app
  answered 200 with `noindex`. Soft 404s climbing into the hundreds means the
  sitemap is advertising URLs that no longer resolve.

- **Moderation.** The site takes no submissions since accounts were removed (Dec
  2026). What the sync brings in is guarded by `shared/blockedSources.ts`, which the
  daily sync also uses to take down what is already listed, and by the new-source
  hold (`shared/sourceHold.ts`). skills.sh's own audits are not evidence of
  safety: it rated 3,841 skills of one malicious campaign "pass".
- **Backups.** D1 can be restored to any minute of the last 30 days, for free.
  Nothing older is kept, and the raw SKILL.md files in R2 have no backup. Decide
  whether that is enough or a regular export is worth having.

- **Uptime monitoring: notice when D1 is down.** Better Stack has a keyword check on
  skillbundle.dev. Its other monitor watched the Convex deployment, which was deleted on
  Dec 28 2026, so remove that one if it is still there. Something has to take its place: our pages are cached for a day or a week and then served stale,
  so they keep answering 200 while D1 is down. Watch an address that reads D1 on
  every request. There is none yet.
  The keyword is the home page's headline (`Find the right skills`), so rewording
  that means changing the monitor too.

### PageSpeed Insights findings (Sep 2026)

Run against the live home page when the site was on Next. The findings about Next's
own flags and polyfills went away with it. Two are left, and neither is planned:

- **The main stylesheet: 381 KB raw, 52.6 KB compressed**, from Tailwind plus the
  design system. Shrinking it means auditing the generated utilities.
- **Unused JavaScript**, spread across the app's chunks. Revisit only if a real user
  complains about load time.

### Server-only protection: done, after a Vite upgrade (Dec 2026)

Resolved Dec 9 2026; kept as a record. Fourteen `lib/` files carry TanStack
Start's `import "@tanstack/react-start/server-only"` (Next's
`import "server-only"` had been a no-op shim on Start), so a production
build fails if browser code ever imports one:
`category-blurb`, `category-counts`, `category-skills`, `og/fonts`,
`og/images`, `og/templates`, `run-repo-match`, `shared-secret`,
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
(now `cf observability tail --worker skillbundle-production`)
(52 live requests): median 401 ms CPU. Most of it is a fixed cost: a request
that lands on a fresh isolate first loads the server bundle (`router-*.mjs`,
imported lazily by the entry), and with thin traffic most requests do. The
same skill pages cost 22 to 50 ms on a warm isolate and 450 ms or more on a
cold one; even `/favicon.ico` was 162 ms. A local profile
(`wrangler check startup`, now `cf workers check`, on a copy of the build that imports the router
eagerly) put about 104 of 179 ms in compiling the code, so the cost scales
with bundle size.

Done: the share-image routes (`src/routes/(og)/`) load Satori, resvg and the
fonts with `await import()`, which took the bundle from 7.0 to 5.0 MB and a
cold local request from about 185 to 155 ms.

Cost is small either way: Workers Paid includes 30M CPU-ms a month and an
extra million is $0.02, so 1M uncached loads at 400 ms is about $8. The gain
from more work is a faster uncached page, not money. Open options:

1. Load rarely visited pages' components on demand on the server (`/dev`,
   compare), e.g. `lazyRouteComponent`.
   TanStack's auto code splitting applies to the browser build only, so every
   page's code is in the one server chunk. The gain is smaller since the account
   pages went.
2. Skill pages cost about 170 ms more than the floor when cold. Likely shiki:
   each language's grammar is its own large chunk (`cpp` 838 KB,
   `emacs-lisp` 793 KB). Profile one cold skill page before changing anything.

**Tried and dropped, Dec 12 2026: minifying the server build**
(`environments: { ssr: { build: { minify: true } } }` in vite.config.mts).
It took `router-*.mjs` from 5.1 to 2.2 MB, but the same 18 uncached staging
pages measured median 439 ms CPU minified against 350 ms before: no gain
inside the noise. V8 compiles a function when it first runs, whatever the
file size, so bytes alone are not the cost. Don't retry it for CPU.

**Where the Dec 2026 CPU actually came from** (21M CPU-ms a day on Dec 10-11,
~125k Worker requests a day, from Cloudflare's GraphQL analytics): crawlers.
A distributed one (Windows Chrome 145/143 user agents, thousands of US IPs at
~40 requests each) walks every skill page and tab plus `/compare`, and each
uncached page rebuilds in a fresh isolate. Each uncached page also asked
GitHub for stars, now cached per repo (`src/server/github-stars.ts`), and
highlighted the SKILL.md on every tab, now Overview only (`getSkillDocument`
in `src/server/skill-page.ts`). Still open: a Cloudflare rate-limit or
challenge rule for that crawler.

### Branch testing and previews (Dec 2026)

**Decided Dec 9 2026: no automatic branch previews for now.** Branches are
tested locally: `pnpm dev` runs on the staging database. Only the production
Worker builds from GitHub, and only its production branch. For an occasional
look at new code on live data: `cf workers versions create --mode production`,
open its version URL, then deploy it with `cf workers deployments create` (or
don't). Its limits: no `/dev` (Cloudflare Access doesn't guard the version URL),
no migration that production's database hasn't had, and anything it writes is
real.

If a per-branch link becomes useful (phone, sharing, a link on each PR):
connect the **staging** Worker (`skillbundle`) to Workers Builds with
preview builds on, `pnpm build:staging`, the staging `VITE_` values as
its build variables, and Turnstile's always-pass test key (preview
hostnames aren't on the real widget's list). Never previews from the
production Worker: they would write real data and run branch code against
production's database.

The staging catalog is a copy of production from Dec 26 2026. Staging has no
schedules, so it gets newer only when `daily-sync` is started there by hand,
which costs skills.sh, GitHub, Voyage and TypeSafe calls. Fine for layout,
components and search behaviour; wrong for anything about current data (new
skills, trending, install charts).

### Search: the indexing gap, measured — Sep 2026

First read of Search Console with real data in it (19 Sep 2026, covering the
period since the sitemap was submitted on 10 Sep). The numbers are recorded so that nobody has to
re-derive them:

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
and has never fetched it. `src/server/robots.ts` now disallows `/*_rsc=`; that comment
carries the full argument for why it is safe.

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
  section above.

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
   **Typesense, not D1** (`skills.tags` is a JSON list, which has no cheap
   query there; see `src/lib/category-skills.ts`); the page copy is
   reused from `shared/categoryDefinitions.ts` so it cannot drift from the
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
add little to search that the Overview doesn't already carry" (`src/server/robots.ts`)
is now contradicted by data. If audit verdicts are what earns impressions, the
move is to put the verdict on the Overview, not to re-open the tab.

**Housekeeping, cheap:**

- Bing is still not set up. One-click import from Search Console at
  bing.com/webmasters, and it also feeds DuckDuckGo. Also carries IndexNow,
  which is a push-on-change protocol — a real fit for a catalog with a daily
  sync, and cheaper than waiting to be crawled.
- The home `<title>` deliberately omits an install count where every competitor
  leads with one ("8,021+", "23,600+"). Doing it properly means threading a
  true, cache-consistent number into a cached title; see the comment in
  `src/pages/home/metadata.ts`.
- `skillbundle.app` is a different product with a similar name. Worth knowing
  before reading a branded-query report.

### Parked, with reasons

- **Sentry (or equivalent) error monitoring.** Deferred deliberately, Sep 2026.
  What exists is `error_boundary_shown` (`src/lib/analytics.ts`), which reports a
  count and the boundary's name and nothing else: no stack trace, no grouping, no
  alerting. A server error is also in the Worker's logs
  (`cf observability tail`), a browser one is nowhere. That is workable at launch
  traffic and stops being workable quickly. Cost when picked up: a dependency, env
  vars, and source-map upload wiring.
- **The analytics proxy costs a Worker request per event, on purpose.** `/api/op/*`
  (`src/server/openpanel-proxy.ts`) sends events through our own address, so ad
  blockers don't eat them, and forwards only the headers it names, so no cookie
  reaches the vendor. If the request count ever matters, point the SDK straight at
  `api.openpanel.dev` (`apiUrl` in `src/lib/openpanel.ts`). A cross-origin request
  carries no cookies either. What it gives up is the ad-blocker resistance.
- **Security headers, then a CSP.** The Next app set HSTS, `X-Content-Type-Options`,
  `Referrer-Policy` and `Permissions-Policy`. They were lost in the move: the live
  home page sends none of them (checked Dec 28 2026). `src/server.ts` can add them to
  every page. A Content-Security-Policy is separate and still parked: doing it
  properly means nonces, which a page cached for everyone can't have, and a
  report-only rollout.
- **Separate GitHub token for user-triggered requests (Sep 2026).** The jobs Worker
  and the site's Worker each have a `GITHUB_TOKEN` secret (5,000 REST calls an
  hour). The daily sync uses the first; repo matching and star counts use the
  second. GitHub counts per account, so two tokens from one account still share the
  limit: heavy user traffic can then use up the sync's budget, and a big sync can
  make user requests fail. A token from another account, or a GitHub App, set on the
  site's Worker only, isolates the two. No code has to change.
  An app-wide rate limit was tried for this instead and removed before launch: a
  limit everyone shares lets one visitor lock everyone else out, which is worse than
  the problem it guards against (`shared/matchLimits.ts`). Pick this up if either
  Worker's logs show it hitting GitHub's limit.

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
2. **Content lives in R2.** `contentUrl` is `/api/skill-file/<hash>`, fetched at
   view time; SSR means reading both sides from the bucket on the server. That's
   fine for a cached page (paid once per rebuild, not per reader) but it is new
   server work.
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

**To reproduce locally** you need real content, since the e2e suite's seeded files are
too small. `pnpm dev` runs on the staging database, a copy of production, so open the
History tab of a skill with a long SKILL.md (`/pbakaus/impeccable/impeccable`).

### TypeScript 7: wait for 7.1 (Aug 2026)

`pnpm add -D typescript@^7` installs cleanly and `tsc --noEmit` passes on this
codebase, but `pnpm lint` dies with
`TypeError: Cannot read properties of undefined (reading 'Cjs')` from
`@typescript-eslint/typescript-estree`. Not a version-pin problem: even
`typescript-eslint@8.66.0`, the latest then, declares
`typescript: ">=4.8.4 <6.1.0"` and there was no v9 line. Reverted to `^5`.

This is a known, reported issue and the fix is expected in **TypeScript 7.1**.
Migrate once that ships. The bump is one line.

### Version archive (Aug 2026)

The archive behind each skill's History tab: one `skill_versions` row in D1 per
SKILL.md change, and the raw file in R2.

- **Nothing prunes it.** Install history is cut to 180 days
  (`jobs/src/prune-history.ts`). Versions are kept forever, and a delisted skill keeps
  its whole archive. Rows are cheap; the files are the bulk, though files with the same
  content are stored once. Not scheduled, because the shape is a product decision and
  not a cleanup: a product that shows history deleting its own is a feature change. The
  options (cap versions per skill, drop the file but keep the row and its description
  diff, or age out on a window) differ in what a user loses. Count how many rows with
  `is_baseline = 0` are added a month before designing it.
- **The previous audit verdict is saved and not shown.** `skill_audits` keeps
  `previous_worst_status`, `previous_worst_risk_level` and
  `worst_status_changed_at`, because a lost verdict can't be recovered. "This used
  to pass" belongs on the skill page's Security tab.
- The diff renderer wraps long lines rather than scrolling them. That is forced,
  not preferred — CodeView's horizontal scroller lives in its shadow root while
  the vertical one has to live outside, and no placement of the height cap
  merges them (measured, including `max-h-96 overflow-auto` directly on
  CodeView). If this ever hosts code-dominant files, add a wrap toggle rather
  than flipping the default.

### skills.sh is a competitor's API (Aug 2026)

The sign-in itself is done: a Vercel OIDC token from `skills-token-relay/`, with the
old API key as fallback (`shared/relayToken.ts`, `jobs/src/skills-auth.ts`). Keep
`SKILLS_SH_API_KEY` set, or a relay outage becomes a sync outage.

What stays true for any decision about what this app should be: skills.sh is Vercel,
and OIDC auth ties every consumer to a Vercel team and project. Our entire catalog is
downstream of an API that a competitor controls, meters, and can identify us on.

### Embedding-powered catalog features (parked while monitoring is the focus)

Context (Aug 2026): skills.sh launched Packs and their v1 search API now does
semantic search on multi-word queries, so "we have embeddings and they don't" is
false. What is still true is that **their embeddings only answer query → skill.
Nobody uses embeddings for structure**: skill ↔ skill relationships, clustering,
overlap, mapping. Every idea below lives in that gap, and all of them run over
the 512-dim `voyage-4-lite` vectors already sitting in Vectorize (500+
install skills only since Oct 2026; see `shared/aiFloor.ts`).

The pairwise math is already written: `cosine` in `src/server/d1/repo-match.ts`.
What a score means, measured for voyage-4-lite in Oct 2026: ~1.00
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
Vectorize index with a small limit — one cheap call per skill, in the jobs Worker.
Vectorize orders by rounded scores, so score the results again with the real
vectors, as `nearest` in `src/server/d1/repo-match.ts` does. Store the neighbor
list in D1 so the page reads it with the skill. Smallest item here, and it doubles as the SEO play:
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
it runs in the jobs Worker with the key server-side.

**Category tags are built** (`shared/jev.ts`, `jobs/src/tag-skills.ts`, Sep
2026): 28 categories, a Category filter on the home page, and a Categories
block in the skill page sidebar. The tuning lessons are in
`shared/categoryDefinitions.ts`.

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
capability?"). The skill page's History tab can then play down typo fixes and
point out quiet behavior changes. Today it shows the diff but says nothing
about what an edit did. Jev can also pick the single most significant hunk
from code-split candidates, so the tab shows "what changed" without generating
text.

**2. "Describe what you need" search.** A submitted-sentence mode, separate
from the search-as-you-type box: embed the query, take the top ~50 from
Vectorize, then one Jev request reranks them and answers
whether any of them fits at all. Saying "nothing in the catalog does this" is
the part vector search can't do. Needs a server path (Typesense is
browser-direct today) and a limit in `shared/matchLimits.ts`. Closest reference is
TypeSafe's skill-suggestion cookbook, which ranks a 182-skill roster this way.
Related but separate: Typesense hybrid (keyword + vector) search in the main
box, which needs no Jev but does need query embeddings, and our stored vectors
are Voyage, so either a server hop per query or a switch of embedding model.

**3. Rerank repo matches.** `shared/repoRanking.ts` scores the top 100 by
`vectorScore x packageMultiplier x popMultiplier`, where the package bonus is a
plain substring hit. Replace or supplement that with a Jev Noul per candidate
("would this skill be useful in this repo?", state = the fingerprint), and a
Choice over the repo's own package list plus "none" to give each result a
verified "matched because of X". That would make `matchedPackages` worth
showing (see "Match repo: deferred features"). Cached per repo, so cheap.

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
so this is light-only. Reachable in `catalog-controls.tsx`'s mobile filter sheet.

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

### Parked from the skip-link / landmark review (Aug 2026)

What is left from that branch's panel review.

- **Eighteen near-identical page width wrappers.** `mx-auto max-w-{2,4,6,7}xl px-4
pt-{12,16,20,24} pb-{20,24}`, copy-pasted across every route, with drift
  already in it — the padding varies by no stated rule. Now that
  `src/pages/main-layout.tsx` owns the landmark, the only per-page concern left is
  essentially the width, so a `PageContainer` taking a width token would express
  it. Deferred because it touches every route in the app for zero user-visible
  change, and the branch that surfaced it was about landmarks; the two shouldn't
  ride together. The genuine exceptions to preserve: home has no vertical
  padding, `not-found` uses `pt-24`.

- **Deeply unmatched URLs draw the page frame twice.** `/a/b/c/d/e` answers 404 with
  two headers, two footers and one `<main>` inside another (checked on the live site,
  Dec 28 2026). `/nope-not-an-org` is right. `defaultNotFoundComponent` in
  `src/router.tsx` wraps the 404 in `MainLayout`, and so does the layout around it.
  `e2e/landmarks.spec.ts` checks only the one-segment case.

### Tighten SKILL.md slug matching to whole-word prefixes

`matchesSkillId` in `shared/skillMatch.ts` is the loose rule for which SKILL.md
belongs to a skill. Bare `kebab.startsWith(slug)` has no word boundary, so slug
`test` matches a file named "Testing Library Helper" (`testing-library-helper`).
The tightening is `kebab === slug || kebab.startsWith(slug + "-")`: whole-word
prefix only, a one-line edit.

It only gets what the exact rule left over (`shared/discoveryPlacement.ts`), so it
matters less than it did. But a wrong guess still binds the wrong file
(`jobs/src/find-files.ts`), and the skill's page then shows that file. Repairable
(tighten, search again, the skill rebinds) but a live, visible bug.

Deferred (Jul 2026) because it changes matching for the entire existing catalog.
First look at whether any skill matched today would lose its file.

### Match repo: deferred features (recents, match counts)

Shipped (Jul 2026): repo mode morphs the composer card in place — the composer
is a single input row + chin (no separate control row anymore; filter toggles
sit inside the input, sort lives in the chin), Analyze inline in the input row
(URL-bar pattern), chin persists with the mode switch in its right corner
("Match repo →" enters, "← Search skills" exits), repo-shaped query
carry-over, Esc-to-exit, and repo-result narrowing (Official toggle +
Best match / Most installed).

Still to build:

- **RECENT** list of previously analyzed repos with match counts
  (e.g. `joncoronel/skillbundle · 42 matches`), kept in the browser.

Container decision, updated Jul 2026: the original vision (Paper artboard "F")
put these in a **popover on the button** — but that was designed when repo mode
was a clunky separate toolbar worth avoiding. Now that the mode is a pleasant
in-place morph, the current lean is to build them **inside repo mode**: the
repo empty state under the input is the natural home for RECENT
(replacing the single example button). The popover only earns its keep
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

`src/components/ui/cubby-ui/**` is vendored, so a registry add overwrites local
edits silently. Keep this list to exactly what is still local — everything that
gets upstreamed should be deleted from it, or the list becomes a to-do nobody
trusts.

**Currently three entries.** An earlier round of this list had nine; the other eight
were fixed upstream in cubby-ui and came back in the next `shadcn add`, which is
the outcome to aim for. That round is worth copying: the Switch's `squash`
variant, CopyButton's `display: contents` wrapper and the `sr-only` removal from
Button all landed upstream in better shape than the local patch had them.

The Dec 2026 update retired three more. Upstream deleted the drawer's
`html:has()` scroll rules itself. Button's local loading defaults (our `Spinner`,
label kept visible) were dropped rather than re-applied: a button that
keeps its label while pending uses `disabled` and `aria-busy` instead of
`loading`. The tooltip's local `chrome` variant gave way
to upstream's `inverse`, which matches it in light mode and is near-white in
dark mode.

The late Dec 2026 update (Base UI 1.10, the rebuilt Drawer) retired nothing: the
TransitionPanel and skeleton entries were re-applied, and upstream had not touched
either file. It added the Sheet entry. `shadcn
add` does not delete files upstream removed, so three old Drawer hooks were
deleted by hand.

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
  indirectly. `reset-password-form.tsx` renders `TransitionPanel` now, but the
  measurement behind it is from `src/components/ui/cubby-ui/crossfade.tsx` (ours, not vendored
  — it just lives in that folder), which had the same bug in
  the same shape — `transitionstart` for `opacity`, `filter` and `translate`
  fired ~430ms into a `/settings` load, on both tabs, until the same change
  landed. Worth upstreaming; if it does, this entry goes away.

- **`skeleton/skeleton.css` — the shimmer waits 300ms before sweeping.**
  Upstream runs `shimmer 1.5s -0.75s linear infinite`, starting the moment a
  skeleton mounts. Chrome on Android stalls drawing for 200 to 900ms when
  anything animates within about 300ms of a URL change (measured on a Galaxy
  S25 Ultra, Chrome 158, Dec 2026: a transition alone and a `pushState` alone
  were smooth, both together froze the screen), and a route's
  `pendingComponent` skeleton mounts on exactly that frame. A tap to an
  uncached repo page froze until ~1s; with the sweep held it was on screen at
  ~200ms. **Re-apply by changing the animation to
  `shimmer 1.5s 300ms linear infinite backwards` and giving `@keyframes
shimmer` a `from { background-position-x: -100% }` and
  `to { background-position-x: -300% }`**, which holds the same half-cycle
  frame upstream starts on. Worth upstreaming: a skeleton visible for a moment
  never shimmers, which is calmer anyway. Separately, the sweep animates
  `background-position`, which repaints every frame (it held that phone to
  ~24fps while running); a `transform` on a pseudo-element would fix that
  upstream. **Also re-apply** the `@media (prefers-reduced-motion: reduce)`
  rule that sets `.skeleton-shimmer { animation: none }`: upstream's skeleton
  has none, though its `shimmer.css` does.

- **`sheet.tsx` — a non-modal Sheet leaves Android's back button alone.**
  Upstream wraps every `SheetViewport` in `withCloseWatcher`, so back closes the
  sheet instead of leaving the page. The selection bar is a non-modal Sheet that
  stays open and refuses to close, so it swallowed back once after every tap.
  **Re-apply by reading `modal` from `SheetConfigContext` in `SheetViewport` and
  passing `render` through unwrapped when it is `false`.** Guarded by
  `e2e/floating-bar-clearance.spec.ts`. Worth upstreaming, for Dialog too.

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

- **ESLint 10 and Node 26 types** — held back in the Dec 2026 upgrade, when everything else
  moved to its latest major. `eslint-plugin-react`, `eslint-plugin-import` and
  `eslint-plugin-jsx-a11y` support ESLint 9 at most. `@types/node` stays on 24 because CI
  runs Node 24.

- **Two TypeScripts are installed on purpose** — `tsc` is 7.1 (`@typescript/native`), and the
  package named `typescript` is 6.0, only because `typescript-eslint` still loads the old API
  and refuses to start without it. Once typescript-eslint/typescript-eslint issue 13496 ships,
  drop the alias and install `typescript` 7 alone.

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

- **Fast-delete for dead-but-installable skills ("Fix 2")** — deferred. Full context in
  `docs/skill-lifecycle.md` ("Dead-but-installable skills & the Fix 2 decision") and the
  `/dev` "Dropped by skills.sh" count. Only revisit if that climbs past 500.

- **Wheel zoom on the install chart (`zoomX`)** — built, measured, removed. TanStack
  Charts' `zoomX` works correctly on the chart's time scale (verified: 31 bars → 9 → 72,
  with the tick cadence adapting per zoom level), but it "captures wheel input only while
  the plot control is focused", so the wheel does nothing until you click the chart first.
  `ZoomXOptions` exposed no way to change that then, and focusing its control on `pointerenter`
  does not work — the control (`rect[tabindex="-1"]`) is not in the DOM at hover time.
  It also cost interaction smoothness: with `zoomX` mounted, the tooltip and the bars'
  hover dim both went visibly laggy under real pointer input. Do not trust a synthetic
  probe to check this — one was written, sampled tooltip opacity across 25 moves spaced
  28ms apart, and reported no difference at all, because that input rate never provoked
  the per-event cost that a real mouse at 60-125Hz does. Verify by hand.

  The library has had that option since 0.18 (`zoomX` wheel activation: focus, modifier or
  always; installed since the Dec 2026 move to 1.6), so only the interaction cost is left to
  re-check by hand. The alternative, if that cost is still there, is a custom wheel
  handler: the range is already two day indices, so widening and narrowing it is
  arithmetic and needs none of `zoomX`'s scale inversion — and it adds no per-event
  listener to the plot.

- **Widen the charts' history window past 90 days** — discussed Aug 2026, not done.
  `HISTORY_DAYS` (`src/server/d1/live.ts`) is 90; both the install chart and the
  compare chart read that window. The data is there: history is kept for 180 days
  (`KEEP_DAYS` in `jobs/src/prune-history.ts`), and each skill also keeps its last count
  from before that, so a 180-day window loses nothing at its edge.

  What stops it is the install chart, whose bars stop being readable. Bar width is 80%
  of the smallest gap between points, and the plot spans 596 units: measured 6.81 at 71
  points, 5.36 at the 90 cap, and 2.66 with 0.67px gaps at 180 — the bars merge into a
  solid block, and `radius: 4` clamps to half-width so each becomes a lozenge. Full range
  would need a different bar treatment (or an area mark) at that density.

  The compare chart is lines only and needs no change. The range control already
  makes a longer window cheap to look at, which is most of what raising it would buy.

# Leaving Vercel: research notes (TanStack Start, OpenNext, vinext, Railway)

Researched 2026-10-14, the day after TanStack Start 1.0 went stable. **Decision:
not now.** This file is a starting point if the question comes back, not a plan.
Every claim about TanStack Start or Cloudflare below was true on that date and
should be re-checked before acting on it. Both were moving fast.

## Why it was parked

- **The money is small.** Cloudflare Workers Paid is $5/mo and includes 10M
  requests; we serve about 2M a month. Expected cost about $5-8/mo against
  Vercel's ~$20-30/mo after the Oct 2026 bot fixes, so roughly $200-300 a year.
- **The work is large.** Several weeks: every route, the whole caching layer,
  auth wiring, OG images, and the e2e suite that guards instant navigation (see
  "Porting inventory").
- **The risky part was the unsettled part.** Caching SSR pages on Cloudflare,
  which is the only thing that makes a 16k-page catalog cheap, was documented
  wrongly by TanStack at the time (see "Caching on Cloudflare").

Revisit if any of these is true: the Vercel bill stays above ~$30/mo; TanStack's
Cloudflare caching guidance has been corrected and used in production by others;
or there is a reason to leave Vercel other than cost.

## Framework status (Oct 2026)

- **1.0 is stable** (2026-10-13), described by the maintainers as "a formal
  commitment to the APIs we've built". The release candidate was out from Sep 2025.
- **Deployment goes through Vite plus Nitro**, rather than adapters Start
  maintains itself. Cloudflare Workers has a project generator and Vite
  integration, built by a Cloudflare partner.
- **React Server Components are experimental and opt-in.** The docs say they
  "will remain so into early v1". The API is `renderServerComponent` and
  `createCompositeComponent` from `@tanstack/react-start/rsc`. Composite
  Components work the other way round from Next: the server leaves slots and the
  client fills them. In the 1.0 post the maintainer said he stopped using RSC on
  tanstack.com because it was hard to reason about what ships where.
  **Recommendation: don't use them.** Loaders, server functions and Convex React
  Query cover everything we do with server components now.
  - Known limits if they're ever used: slot children are opaque on the server
    (`Children.map` and `cloneElement` don't work); render-prop arguments must be
    serialisable; Start's own serialisation isn't available inside them; when
    caching them in React Query, set `structuralSharing: false`.
- **Selective SSR** lets each route render fully on the server, load data on the
  server but render on the client, or be client-only.
- **No built-in image, font or metadata tools.** Start's own comparison page
  lists replacing `next/image`, `next/font` and the metadata conventions as
  migration work.

## What would happen to UX

### Client navigation: can match today

- TanStack Router preloads route code and loader data on hover or intent
  (`defaultPreload: 'intent'`).
- `pendingComponent` gives an immediate skeleton, but **`pendingMs` defaults to
  1000ms**, which must be set to 0 to get today's instant-skeleton feel.
- Data already comes from Convex through React Query, which fits Start well.
  Convex has an official TanStack Start integration (SSR in the loader through
  `ensureQueryData`, then the websocket keeps it live).
- **What's lost:** Next's Partial Prefetching hands out one reusable App Shell
  per route, with the `'use cache'` data already baked in. Start has no
  equivalent, so the feel has to be rebuilt per route with loaders and pending
  components, and nothing enforces it unless new tests are written.

### Hard loads (first visit, e.g. from Google): depends on caching

- Today every route has a prerendered static shell on the CDN, and the dynamic
  parts stream in (PPR). **Start has no partial prerendering**, so you cache
  whole pages or nothing.
- Whole-page caching suits this app, because all per-user data already loads on
  the client over the Convex websocket. Skill pages are the same for everyone.
- But skill pages had only a **~5% cache hit rate** (measured Aug 2026), because
  traffic is thin across ~16k URLs. So most real visitors would hit a miss and
  get a Worker SSR render. It feels fast only if loaders defer data so the
  skeleton streams first. If a loader awaits Convex before streaming, the visitor
  sees nothing until the query returns.
- `bundle/[id]` is the one page that reads request-time data (`io()`), so it
  would just be uncached SSR.

## Caching on Cloudflare (the crux)

- **TanStack's ISR guide was wrong for Cloudflare at the time.** It says to set
  `Cache-Control` headers and let the CDN cache the page. On Cloudflare, Workers
  run _in front of_ the CDN, so those headers alone cache nothing. See TanStack
  issue #7527 (opened 2026-06-02, still open), and PR #8518, which corrects the
  guidance. Check whether that PR merged and what the guide says now.
- **What does work: Workers Cache** (launched 2026-07-06). Turn it on with
  `"cache": { "enabled": true }` in the Wrangler config. It's a regionally
  tiered cache in front of the Worker, controlled by standard `Cache-Control`
  headers.
  - It only stores responses whose `Cache-Control` includes `public`,
    `must-revalidate` or `s-maxage`. `private`, `no-store`, a `Set-Cookie`
    header or `Vary: *` bypass it. Only GET and HEAD are cached.
  - **Gotcha:** `s-maxage` turns off stale-while-revalidate. For SWR on HTML,
    use `public, max-age=..., stale-while-revalidate=...` without `s-maxage`.
    TanStack's guide and third-party guides show `s-maxage` together with SWR,
    which doesn't serve stale on Workers.
  - **Purging:** set a `Cache-Tag` response header and call
    `ctx.cache.purge({ tags: [...] })`. Also supports purging by path prefix and
    purging everything. Purges are scoped to the Worker entrypoint, not the zone.
  - Zone Cache Rules have no effect on a Worker's responses.
  - Billing: a hit costs one Workers request ($0.30 per million after the
    included 10M) and no CPU time. There's no per-write fee like Vercel's ISR
    writes, so crawler traffic would cost close to nothing. That's the real
    structural advantage of the move.
- Workarounds people used before Workers Cache (from #7527): page HTML in KV with
  tag invalidation, KV-cached query results, or Cloudflare Snippets on a Pro
  zone. Workers Cache should make these unnecessary; confirm.
- **Mapping our invalidation:** Convex's `revalidateSiteTag` pings would become
  `Cache-Tag` purges. Tags today are `home-popular`, `skill-sync` and
  `skill-content` (`lib/cache-tags.ts`, `convex/lib/revalidate.ts`). The model
  carries over.
- **What has no equivalent:** the 22 `'use cache'` files cache _data and
  components_ across requests (`lib/skill-cache.ts`, `source-skills.ts`,
  `well-known-index.ts`, `category-*`, `search/typesense.ts`, `og/images.tsx`,
  sitemap, the skill-history components). Whole-page caching covers most of it.
  The rest would need KV or the Cache API, or reliance on Convex's own query
  cache. Note that the Cache API is per data centre and doesn't use tiered caching.

## Porting inventory (Oct 2026 snapshot)

Re-run this before starting; the counts will have drifted.

- **next.config.ts:** `cacheComponents`, `partialPrefetching`,
  `experimental.instantInsights`, `serverExternalPackages: ["@vercel/oidc"]`,
  `outputFileTracingIncludes` for the `assets/og/**` fonts, a Turbopack shiki
  theme alias, security headers (HSTS, nosniff, Referrer-Policy,
  Permissions-Policy), and the `withBotId()` wrapper.
- **Routes:** 33 `page.tsx`. `generateStaticParams` on `[org]`,
  `[org]/[repo]`, `site/[source]`, `skills/[category]` and both `[skillId]`
  layouts. `generateMetadata` on about 15 routes. 11 `loading.tsx` files, 4
  error and not-found files, plus `sitemap.ts`, `robots.ts` and `manifest.ts`.
- **OG images:** 9 `opengraph-image.tsx` files, plus the versioned bundle OG
  route `bundle/[id]/og/[v]`, all using `next/og` `ImageResponse`. On Workers
  this means satori plus resvg WebAssembly, and ~16k skill OG images rendering
  on Worker CPU. Check CPU limits and cache them.
- **Route handlers:** `api/revalidate`, `api/skills-token`, `api/op/[...path]`
  (OpenPanel proxy) and `api/op/s` (the SDK script, using
  `next: { revalidate }`).
- **Server actions** become Start server functions: `analyzeRepoSignedOut`
  (`app/(main)/actions.ts`, which uses `headers()` and BotID), and
  `getSessions` and `revokeSession` (`app/(main)/settings/actions.ts`, Clerk).
- **Navigation APIs:** `next/link` in 46 files; `useRouter` 20 hits,
  `usePathname` 12, `useSearchParams` 9, `notFound` 20, `redirect` 1;
  `useSelectedLayoutSegment` (`components/skill-tabs.tsx`), `useLinkStatus`
  (`components/link-pending.tsx`), `next/dynamic` (`skill-detail-sheet.tsx`) and
  `catchError` (`components/data-error-boundary.tsx`).
- **Fonts:** `next/font/google` (Google Sans Code) and `next/font/local` (Open
  Runde) in `app/layout.tsx`.
- **Convex server reads:** `convex/nextjs` in 12 files (`fetchQuery`,
  `preloadQuery` + `usePreloadedQuery` for bundles, `fetchAction`).
- **Clerk:** `@clerk/nextjs` in 25 files, with `clerkMiddleware` in `proxy.ts`.
  This becomes `@clerk/tanstack-react-start` and Start middleware. Auth uses
  custom forms (`useSignIn`/`useSignUp`), not prebuilt components, so the swap
  is mostly imports. Keep the inverted private-route list logic (see
  docs/architecture.md §3).
- **URL state:** nuqs uses `nuqs/adapters/next/app`; switch to its TanStack
  Router adapter.
- **Analytics:** `@openpanel/nextjs`, including `createRouteHandler`.
- **Theme:** `next-themes`.
- **Tests:** `e2e/instant-navigation.spec.ts` and two authenticated specs use
  `instant()` from `@next/playwright`, which won't exist. The UX guarantees
  they protect (docs/architecture.md §1, §2, §14, §15) would need new tests.
  Vitest suites tied to Next: `proxy-matcher`, `revalidate-route`,
  `skills-token-route`, `sitemap-*`, `seo`.
- **Docs:** most of docs/architecture.md describes Next-specific rendering.

## Things that only work on Vercel

- **`/api/skills-token`** mints a Vercel OIDC token (`getVercelOidcToken()`)
  that Convex relays to skills.sh, whose documented auth is a Vercel OIDC token.
  Off Vercel this path is gone. The code falls back to the legacy skills.sh key
  (see TODO.md "skills.sh API auth"). Before migrating, either confirm the key
  is still accepted long term, ask skills.sh about another auth method, or keep
  a tiny Vercel function only for minting tokens (check the plan's terms first).
  Worked through in "skills.sh tokens after leaving Vercel" below.
- **BotID** protects the signed-out repo analysis (`instrumentation-client.ts`,
  `checkBotId` in `actions.ts`). Cloudflare Turnstile is the obvious
  replacement.
- **`vercel.json` + `scripts/vercel-ignore-build.mjs`** skip builds for
  markdown-only changes. Cloudflare's build or CI would need the same rule.
  Cache resets on deploy are less of a cost on Cloudflare since there are no
  write fees, but cold misses still cost Convex reads.
- **The Vercel Firewall setup from Oct 2026:** Bot Protection in challenge mode,
  the residential-scraper rule, the Meta AI crawler block, and the
  robots.txt/sitemap bypass. What replaces it on Cloudflare (mostly nothing,
  by choice): "Phase 3: cutover" step 2.

## How to start, if it comes back

1. Re-check everything under "Framework status" and "Caching on Cloudflare",
   especially TanStack issue #7527 / PR #8518 and the Workers Cache docs.
2. Do what Start's own comparison page recommends: port **one representative
   route** first. Use the skill Overview (`/[org]/[repo]/[skillId]`), because it
   carries the most traffic and the hardest caching case.
3. On that spike, measure: hard-load time on a cache miss and on a hit; whether
   the skeleton streams before Convex returns; client navigation with hover
   preload; the Workers Cache hit rate under real crawler traffic; tag purges
   from a Convex ping; and OG image CPU time.
4. Only commit to the full migration if the spike matches today's UX on both
   hard loads and client navigation.

## Re-check, Dec 7 2026

Re-checked after the Dec 2026 spend-limit pauses. **Still not now.** Issue
states below came from `gh` on that date.

### TanStack Start on Cloudflare: unchanged

- Issue #7527 and PR #8518 are both **still open**; the PR has had no activity
  since 2026-09-27. The ISR guide still says what #7527 calls wrong and never
  mentions Workers Cache.
- Workers Cache docs have filled in since October:
  - `ctx.cache.invalidate()` marks entries stale instead of deleting them.
  - `CDN-Cache-Control` / `Cloudflare-CDN-Cache-Control` are the documented
    way to keep stale-while-revalidate, since `s-maxage` still turns it off.
  - **New problem for per-page clearing:** Workers Cache purges always use the
    Free-tier rate limit, on every plan. That is 5 purge requests a minute
    (burst of 25), up to 100 tags each, so roughly 500 tags a minute. That is
    fine for the 10-minute drain but tight after a big sync.
- Still no production example on a large catalog: only a ~235-item demo.
- Start is at 1.170.1 (2026-12-05).

### Staying on Next.js and leaving Vercel

The other route is keeping the app as it is and changing only the host. Next's
own 16.5 docs (`node_modules/next/dist/docs/app/getting-started/deploying.md`)
list only **Vercel and Bun** as verified adapters. Cloudflare and Netlify are
"working on verified adapters". Until then their integrations "may vary" in
what they support.

**OpenNext (`@opennextjs/cloudflare` 1.20.x).** Next 16.5 support merged
2026-12-04 (PR #1533), but Cache Components is not usable for this app yet:

- #1458 (open): a route returns 500 after `revalidateTag(tag, { expire: 0 })`
  under Cache Components. That is exactly how per-skill clearing works.
- #1369 (open): PPR holes never resume when the shell is cached with
  `'use cache'`.
- PR #1318 (open): "run Cache Components staged renders and cache revalidation
  on workerd".
- PR #1504 (merged 2026-11-19) makes the build **warn when Cache Components is
  enabled**.
- R2 cache keys include the build ID, so the cache resets on every deploy like
  it does on Vercel. An R2 write ($4.50/M) costs about the same as a Vercel ISR
  write, so the per-write saving is mostly gone.

**vinext** (Cloudflare's Vite reimplementation of the Next API; Cloudflare's
docs now recommend it for new apps). Its own docs say Cache Components is
incomplete and PPR is "not full Partial Prerendering". Instant navigation would
break:

- #1335 (open): "RSC segment cache prefetch protocol not implemented".
- #1453 (open): `'use cache'` route-handler revalidate is broken.

**Railway (plain `next start`).** Per Next's docs this is fully supported:
one Node process runs Cache Components, PPR, ISR and server actions.

- Cost: Pro is $20/mo including $20 usage. One small replica is about
  $20-25/mo; two replicas plus Redis about $40-50/mo.
- **One replica:** works as-is. The page cache is memory plus local disk.
  Railway's disk is ephemeral, so every deploy starts empty (same as Vercel
  today), but rebuilding a page costs CPU we already pay for, not a per-write
  fee. Crawler sweeps become a capacity problem instead of a billing one.
- **More than one replica:** needs Redis and two custom cache handlers
  (`cacheHandler` for pages, `cacheHandlers` for `'use cache'`, with
  `refreshTags`), or a cache clear only reaches one replica.
- **Railway's built-in CDN** honours `s-maxage` / stale-while-revalidate and
  keys on the query string (so `_rsc` works), but it can only purge the whole
  service. Per-skill clearing would not reach it, so either keep pages off the
  CDN or put Cloudflare in front and purge by URL from the drain.
- **Open Next issues that matter for a long-running server with ~16k paths:**
  - #99335: per-path ISR cache controls grow without bound.
  - #92287, #100492: memory growth and Buffer pinning with the default
    `'use cache'` handler.
  - #99077: partialPrefetching renders each on-demand page four times.

  On Vercel none of these cost us anything, because instances are short-lived.

- #97457 (`expire: 0` leaves dynamic-segment PPR pages on their fallback shell)
  does **not** apply: skill pages read no request-time data, which is the
  repro's "control" case, and that case recovers.
- Also needed: forward `X-Forwarded-Host`/`-Proto` for Clerk, and a skills.sh
  token path (see "Things that only work on Vercel").

### TanStack Start on Cloudflare is viable, and the open issue is about docs

#7527 and #8518 say TanStack's ISR guide is wrong for Cloudflare. They don't
block caching. Workers Cache with the right headers (`CDN-Cache-Control`, not
`s-maxage`) and a `Cache-Tag` per page works today; a comment on #7527 and the
Workers Cache demo both do this. Start also doesn't use Next's Cache Components
machinery, so none of the OpenNext or vinext bugs above apply. Of the Cloudflare
options it is the most workable.

**Why the app fits it.** Everything per-user or live already comes from Convex
in the browser (install counts, Copies, bundles). The server-rendered part of a
skill page is the same for everyone, which is exactly what whole-page caching
handles well. Losing Next's per-component static/dynamic split costs little.

**How using the app would change** (checked against the Start and Router docs
through Context7, Dec 8 2026):

- **Hard loads (from Google or a link).** A cached page is served from the
  nearest Cloudflare location, about as fast as today. On a miss a Worker runs
  the route loader (Convex query), then streams HTML, the same work Vercel does
  on an ISR miss. Workers Cache is per data centre plus an upper tier, so
  expect a lower hit rate than Vercel's. That costs some speed, not money: a
  miss is only CPU.
- **Client navigation works differently.**
  - Today a click fetches a prebuilt RSC payload from Vercel.
  - In Start, hovering a link (`defaultPreload: 'intent'`) loads the route's
    code and runs its loader in the browser against Convex. The data is usually
    there before the click.
  - Loader data can share the React Query cache the live hooks already use, so
    recently seen pages open with no wait.
  - Clicks never hit the server, so they cost nothing on Cloudflare. They do
    cost Convex reads instead of reading a cached page.
  - `defaultPendingMs` is 1000 (with `defaultPendingMinMs` 500), so the
    skeleton appears after a 1s delay unless set to 0. Each route needs its
    own `pendingComponent`.
  - Nothing enforces instant navigation the way Next's App Shell does; the
    guarantee would need new e2e tests.
- **Live data:** unchanged. Convex and Clerk work the same.
- **What gets slightly worse.**
  - RSC is experimental in Start and not recommended, so layout chrome and tab
    shells ship and hydrate as client components: more JS per page. The
    markdown renderer (`components/markdown-content.tsx`, Streamdown) is
    already a client component and code is pre-highlighted on the server, so
    the heaviest part of a skill page doesn't change. Pre-highlighting would
    move into the loader or a server function.
  - No build-time prerender of every skill page. Most are built on first
    visit today anyway (~5% hit rate).

**Caching and cost.**

- **Routes set cache headers** with a `headers()` option. Slow data can be
  deferred (an unawaited promise in the loader plus `<Await>`) so the skeleton
  streams first.
- **The Convex drain carries over:** `convex/pageRevalidation.ts` would call a
  tag purge instead of `/api/revalidate`. Its batches of ≤200 every 10 minutes
  fit the ~500 tags a minute purge cap.
- **Crawlers become close to free:** a hit costs $0.30/M requests, a miss only
  CPU, and there's no per-write fee. The Dec 7 scraper would have cost cents.
  This, more than the ~$200-300 a year on normal traffic, is the real argument
  for moving.
- **Unverified:** whether Workers Cache entries survive a new Worker deploy.
  If they don't, refilling is cheap.

**Verdict.**

- **Worth it if bot costs keep coming back despite the firewall,** because it
  removes the cost at the root.
- **Not worth it if the per-skill clearing and firewall rules bring the
  Vercel bill down.** It is a rewrite of every route, caching, auth, OG images
  and the navigation tests, and nobody has published running it at this size.

### Cost: Railway is usage-based, and Typesense is already there

Railway Pro is **not a flat $20.** It is a $20/mo minimum that includes $20 of
usage, billed per second (about $20 per vCPU-month, $10 per GB-month of RAM,
$0.05/GB egress), and anything over that is billed on top. The Typesense
search server (docs/search-overhaul.md) already runs on Railway and uses part
of that credit, estimated at ~$5-10/mo; the Railway dashboard has the real
figure. Set a usage limit in Railway's settings before putting the app there.

| Setup                                           | Rough monthly cost                                       |
| ----------------------------------------------- | -------------------------------------------------------- |
| Vercel (if the Dec 2026 fixes hold) + Typesense | ~$20-30 Vercel, plus Railway for Typesense               |
| Railway for the app and Typesense               | ~$25-35; without a CDN, Railway serves every JS file     |
| Railway + Cloudflare free CDN for static files  | ~$20-25 total, likely just the Pro minimum               |
| TanStack Start on Workers Paid + Typesense      | ~$5 (10M requests and 30M CPU-ms included), plus Railway |

Typesense needs a server, so it stays on Railway in every option. Only the
Workers option cuts the bill meaningfully. Railway alone costs about the same as
a well-behaved Vercel; what it buys is a bounded crawler cost (re-rendering 100k
pages is ~3 CPU-hours, under $0.10) instead of ISR write fees.

### Railway with Cloudflare in front

Putting Cloudflare's proxy (free plan) in front of the Railway app removes
Railway's two weak spots: egress, and the lack of a firewall and edge cache.
Purge by tag and by prefix are on every plan since April 2025, including
Free.

**Two ways to set it up:**

- **Cloudflare caches static files only (recommended).** This is Cloudflare's
  default: it caches hashed JS, CSS and fonts and passes HTML through.
  - Next's cache on Railway stays the **only** page cache, so per-skill
    clearing keeps working through `/api/revalidate` unchanged.
  - Hashed assets never go stale, so deploys need nothing special.
  - Cloudflare also replaces the Vercel Firewall rules (Bot Fight Mode,
    custom rules).
  - Cost: pages come from one Railway region, so first loads are maybe
    100-200 ms slower far from it. A page Next already has cached is still
    cheap to send.
- **Cloudflare also caches pages (not recommended).** Add a Cache Rule for
  skill and catalog paths. This works in principle: Next's `_rsc` query
  parameter keeps HTML and navigation payloads apart on a CDN that ignores
  `Vary`, and Cache Components prefetches use plain pathnames. But it stacks
  two caches, and that is where the bugs come from:
  - **Clearing in the wrong order:** purge Cloudflare before Railway has
    rebuilt and it re-caches the old page, possibly for weeks.
  - **A failed purge is silent:** one layer shows the new page, the other the
    old one.
  - **Deploys:** Cloudflare's copy survives a Railway deploy but points at JS
    files the new build no longer serves, so every deploy needs a full HTML
    purge.
  - **Clerk's cookies:** Cloudflare won't cache responses that set one.
  - **Debugging:** "why is this page stale?" has two places to look.

  Don't do this unless edge latency turns out to matter.

The domain's DNS has to move to Cloudflare for either setup.

### Direction (Dec 8 2026)

Leaning towards **TanStack Start on Cloudflare Workers**: it is the only option
that cuts the bill meaningfully, and it makes crawler traffic close to free
instead of fending it off with firewall rules. Not started.

1. **Wait about a week** and read `vercel usage --breakdown daily` to see
   whether per-skill clearing and the firewall rules hold the Vercel bill.
2. **Then do the one-route spike** in "How to start" (the skill Overview page on
   Workers), measuring:
   - load time on a cache miss
   - whether the skeleton appears instantly
   - tag purges driven by the Convex drain
   - whether the Workers Cache survives a deploy

   That is a few days, not weeks. Commit to the full port only if it matches
   today's UX.

3. **Fallback if Vercel keeps getting paused before then:** Railway (one
   replica) with Cloudflare caching static files only. It is about a day's
   work and needs no code changes beyond deploy config.
4. **OpenNext on Cloudflare:** only once #1458, #1369 and PR #1318 land.

### Migration plan (Dec 8 2026)

How the move to TanStack Start on Workers would go, if the spike passes.

**Phase 0: blockers outside the code.**

- **skills.sh auth.** See "skills.sh tokens after leaving Vercel" below. The
  legacy key is believed to still work, so this does not block the spike.
- **Move DNS to Cloudflare**, still pointing at Vercel. Nothing changes for
  users, and the cutover and WAF need it there.
- **Sign up for Workers Paid** ($5/mo).

**Phase 1: the one-route spike (about 2 to 4 days).** Build it on its own
branch, as a separate Start app beside the Next app, deployed to a
`*.workers.dev` URL and reading production Convex. Port only the skill Overview
(`/[org]/[repo]/[skillId]`). It needs:

- Start with the Cloudflare Vite plugin, and Workers Cache turned on in the
  Wrangler config
- Convex through React Query (`ensureQueryData` in the loader), plus Clerk
  through `@clerk/tanstack-react-start`
- a `headers()` setting `CDN-Cache-Control` with stale-while-revalidate, and a
  `Cache-Tag` per skill
- a small purge endpoint the Convex drain can call
- `defaultPreload: 'intent'`, `defaultPendingMs: 0`, and a `pendingComponent`

Measure the four things in "Direction" above. Stop if any is clearly worse than
today. The Railway fallback stays open either way.

**Phase 2: the full port (several weeks).** Do it on a long-lived branch in the
same repo. `convex/`, most of `components/` and the UI library carry over
unchanged. Order:

1. **Shared foundation:**
   - the root route with fonts, theme and providers
   - the nuqs adapter
   - Clerk middleware, keeping the inverted private-route list
   - our own `Link`/`useRouter`/`usePathname` wrapper, so the 46 files that
     import `next/link` change in one place
2. **Routes, busiest first:** the skill pages and their tabs, then `[org]` and
   `[org]/[repo]`, `site/[source]`, home, categories, compare, dashboard and
   bundles, and finally settings and `/dev`.
3. **Server-side pieces:**
   - the three server actions become server functions, with Turnstile replacing
     BotID
   - the API routes
   - sitemap and robots
   - `convex/pageRevalidation.ts` switches to calling the tag purge
4. **OG images:** satori plus resvg as WebAssembly, cached in Workers Cache.
   Check their CPU time on the spike first.
5. **Tests and docs:** new e2e guards for instant navigation to replace
   `instant()` from `@next/playwright`, and a rewrite of docs/architecture.md.

**Phase 3: cutover.**

1. Deploy the Start app to a preview subdomain on the real zone and run the e2e
   suite against it.
2. Firewall: decided Dec 9 2026 to start with Cloudflare's built-in settings
   and no custom rules. The Vercel rules (live config read that day) were:
   Bot Protection in challenge mode; bypasses for Convex's POSTs to
   `/api/revalidate` and `/api/skills-token` and for robots.txt/sitemap;
   deny `meta-externalagent`; challenge ASNs 398781, 11404 and 6079 on skill
   pages without a referer; deny the exact UA `Mozilla/5.0 (Windows NT 10.0;
Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0
Safari/537.36`; rate-limit
   `^/[^/]+/[^/]+/[^/]+/(history|stats|security|copies)$` to 60/60s per IP.
   On Cloudflare:
   - **Bot Fight Mode stays off.** Cloudflare's docs say nothing can skip
     it (it runs outside the Ruleset Engine), so it could challenge
     Convex's purge calls. Super Bot Fight Mode allows exceptions but needs
     the Pro plan; skillbundle.dev is on Free.
   - **AI crawlers:** "Bot Preference Sync" (managed robots.txt) is on and
     kept. It prepends `ai-train=no` and disallows about 30 training
     crawlers (GPTBot, ClaudeBot, Google-Extended, meta-externalagent, ...)
     but not search engines or answer-time agents (ChatGPT-User,
     PerplexityBot), so SkillBundle can still appear in AI answers. It also
     disallows Baiduspider and PetalBot.
   - **Postponed: the UA block and the tab rate limit.** They existed
     because every crawled page was an ISR write on Vercel; here a miss is
     Worker CPU and one Convex read. Add them if Security analytics shows
     a scraper. On Free: 5 custom rules, and 1 rate-limit rule with a 10s
     window (so 10 per 10s per IP).
3. Point the domain at the Worker. Keep Vercel deployable for a week so you can
   roll back.
4. **Done Dec 9 2026: no handshake parameter on production.** Sign in once
   with Google on the real domain and check the URL you land on has no
   `__clerk_handshake=` parameter. On the workers.dev build (Clerk's
   development instance) every sign-in landed on
   `/?__clerk_handshake=<token>`: a unique URL, so a cache miss (0.9s against
   0.1s, measured Dec 9 2026) and a stray cached copy per sign-in. Next never
   showed it because Clerk's middleware redirects that parameter away; the
   Start app runs Clerk only in the browser, which drops it after the page
   loads. Clerk's server code says production carries the handshake in a
   cookie instead, so it should not appear. If it does, make `src/server.ts`
   redirect any URL with `__clerk_handshake`, `__clerk_handshake_nonce` or
   `__clerk_help` to the same URL without them (keep `__clerk_db_jwt`), with
   `no-store`. That is safe: clerk-js removes those three itself and says a
   browser-only app doesn't need them (`#clearClerkQueryParams` in
   `packages/clerk-js/src/core/clerk.ts`).
5. Port the `vercel-ignore-build` rule to the Cloudflare build or CI, then
   remove Vercel.

Nothing in Phase 0 or 1 touches production, so the spike can run while the
week of `vercel usage` data comes in.

### Branch status (`tanstack-start`, started Dec 8 2026)

The Start app lives in `src/` beside the Next app, which stays the reference
until each route is ported. `pnpm start:dev` runs it in workerd through the
Cloudflare Vite plugin. `pnpm start:deploy:staging` and
`pnpm start:deploy:production` build, carry the previous release's files
(see "Version skew" below) and deploy; `pnpm start:purge:<worker>` clears a
Worker's whole cache in an emergency.

- **Two Workers and the env layout (Dec 9 2026).** `skillbundle` is staging
  (workers.dev, dev Convex, Clerk's development instance);
  `skillbundle-production` is `wrangler.jsonc`'s `production` environment,
  on production Convex and Clerk, serving preview.skillbundle.dev for the
  cutover rehearsal. Public values were renamed from `process.env.NEXT_PUBLIC_*`
  to `import.meta.env.VITE_*`, and each Vite mode has its own file
  (`.env.development.local`, `.env.staging.local`, `.env.production.local`),
  as TanStack Start's and Cloudflare's docs lay out; a committed
  `.env.production` holds only `CLOUDFLARE_ENV=production`. `.env.local`
  may no longer hold `VITE_` values, because Vite reads it in every mode.
  The build refuses a missing public value, a dev key in production and the
  wrong Worker; it was the Polar product IDs, read by the reused Next pricing
  page, that showed a hand-kept list of values would miss some. On this
  branch the Next app no longer works (it reads `NEXT_PUBLIC_*`), so its
  CI checks fail here until the Next app is deleted; production on Vercel
  builds from `master` and is unaffected. Details: architecture.md §17.
- **The Next app removed (Dec 9 2026), before the merge into `master`.** In
  three stages: the files only Next used (the Next routes, `proxy.ts`,
  `next.config.ts`, `vercel.json`, the Vercel build-skip script); the
  `app/` files the Start routes rendered, moved to `src/pages/`; then every
  `next/*` import, the shims and the Next packages. Notes for whoever
  wonders where something went:
  - `next/link` became `components/link.tsx`; `next/navigation` became
    TanStack Router's own hooks; the other shims moved next to their users
    (`lib/convex-server.ts`, `lib/og/image-response.ts`,
    `components/catch-error.tsx`, later folded into
    `components/data-error-boundary.tsx`). Only non-Next shims remain in
    `src/shims/`. docs/architecture.md describes the result.
  - Dead Next code went with it: `'use cache'` and `cacheLife`, the async
    server-component page wrappers, `LinkPending` (could never show on
    Start), `lib/auth.ts`. The home, official and skills pages keep only
    their `metadata.ts`.
  - Scripts lost the `start:` prefix (`pnpm dev`, `build:staging`,
    `build:production`, `preview`, `deploy:*`, `purge:*`, `e2e`), so the
    Workers Builds build command became
    `pnpm build:production && node scripts/keep-previous-assets.mjs`.
  - Vite went to 8.4.2 (rolldown 1.4.0): on 8.0.11 TanStack Start's
    server-only marker ran the build out of memory. Fourteen `lib/` files
    now carry it; see TODO.md "Server-only protection".
  - ESLint keeps the same plugins and findings without `eslint-config-next`.
    `playwright.config.ts` is the Start config; CI runs on Node 24 with the
    `VITE_` names.
  - Still installed: Next 16.5.0, only as an optional peer of `nuqs`, which
    pnpm keeps resolving. Nothing imports it.
- **The switch (Dec 9 2026).** skillbundle.dev serves the production Worker.
  Vercel had paused the project (spend limit, since about Dec 7 22:20 UTC),
  so the site was already down. Steps: deleted the two DNS-only A records
  for `skillbundle.dev` (`216.150.1.193`, `216.150.16.193`), then
  `pnpm start:deploy:production` with `skillbundle.dev` added to the
  `production` routes, which created the custom domain. `www` was a CNAME
  to `39b77e41893f19ea.vercel-dns-017.com`; it is now a proxied placeholder
  A record (`192.0.2.0`) and a "Redirect from WWW to root" rule (301,
  query string kept), as Cloudflare's custom-domain docs say. Without the
  rule, www answered 522 (Cloudflare forwarding to the placeholder).
  "Always Use HTTPS" is on, since Vercel did that redirect and a Worker
  custom domain doesn't. Verified: `http://www.…/x?q` reaches
  `https://skillbundle.dev/x?q` in two 301s. Also checked on the live
  domain: a Google sign-in lands with no `__clerk_handshake` in the URL
  (so no Worker redirect is needed), and OpenPanel receives page views
  from skillbundle.dev. **Rolling
  back** means removing the custom domain from the Worker and restoring
  those three records, with the Vercel project unpaused. Production Convex
  needed no change (see "Production" under the purge notes).
  `SKILLS_TOKEN_URL` still points at `/api/skills-token`, which the Start
  app doesn't have (404), so the sync stays on the legacy skills.sh key, as
  it has been since the pause (see "skills.sh tokens after leaving Vercel").
- **Cutover rehearsal on preview.skillbundle.dev (Dec 9 2026).** The
  production Worker, deployed with `pnpm start:deploy:production`, on
  production Convex (`amicable-guanaco-901`) and production Clerk. Checked:
  every page type answers 200 with its cache policy and `X-Robots-Tag:
noindex`; canonical URLs, `og:url`, sitemaps and `og:image` name
  skillbundle.dev; share images render; a second request is a HIT; a tag
  purge with the Worker's secret answers 200 and empties that page (a wrong
  secret gets 401); the signed-out e2e suite passes (the share-metadata
  specs checked by hand, as the test machine's DNS still cached the
  subdomain as missing). Checked by hand, once all five Worker secrets
  were set: a real Google sign-in on production Clerk, and the signed-out
  Match repo check through Turnstile. Signed-in e2e can't run there:
  Clerk's `+clerk_test` accounts exist only on the development instance.
  - **Analytics only on the site's own host.** OpenPanel refuses events
    from preview.skillbundle.dev ("Invalid cors or secret"; the project
    allows skillbundle.dev), and the refused request never completed in
    Chromium, so every page waiting on "networkidle" timed out.
    `src/lib/openpanel.ts` now starts analytics only when the page's host
    is `VITE_SITE_URL`'s, which also keeps preview and test visits out of
    the numbers.

- **Ported:** the root document, the `(main)` layout and its 404 page (both
  reused as-is), and both kinds of skill page with all five tabs (Overview,
  History, Stats, Security, Copies): GitHub (`/$org/$repo/$skillId`) and
  well-known (`/site/$source/$skillId`). Both trees' route files are a few
  lines each; the shared pieces are in `src/lib/skill-routes.tsx`.
  Group A too: pricing, privacy, terms, add, dashboard, compare,
  bundle/local, sign-in (with reset) and sign-up (with both OAuth callbacks).
  Their routes render the Next page component as-is, and
  `src/lib/next-metadata.ts` turns its `metadata` export into `head()`.
  Cached a week with no tag (`staticPageCacheHeaders`). Signing in works end
  to end: Clerk's form, the new-device email code, then Convex reports the
  session as authenticated and the dashboard shows the signed-in view.
  Clerk's sign-up CAPTCHA (Turnstile) would not load in the in-app browser
  pane; it worked in a normal browser. `@clerk/react` doesn't read
  `NEXT_PUBLIC_CLERK_SIGN_*_URL`, so src/providers.tsx passes them, plus
  router hooks so Clerk's redirects stay client-side.
  Group B too: home, `/official`, `/skills` and `/skills/$category`. Their
  markup moved into `components/catalog-pages.tsx` (Next pages may only export
  page fields), and each has a cached GET call in `src/server/catalog.ts`:
  home is a day under `home-popular`, `/official` a day under `skill-sync`,
  the category pages a day untagged (Typesense-backed, untagged on Next too).
  The category paragraph is worked out on the server (`lib/category-blurb.ts`)
  so the ~11 KB of category definitions never reaches a browser bundle.
  Signed-out "Match repo" was a Next server action; it is now a POST server
  function (`src/server/signed-out-repo-match.ts`) behind the same import
  path, sharing `lib/signed-out-repo-match.ts` with the Next action. It reads
  the visitor IP from `CF-Connecting-IP` (on Workers, `x-real-ip` and
  `x-forwarded-for` are whatever the visitor sends). The Worker needs
  `REPO_MATCH_SECRET` (`wrangler secret put`) for it to work.
  - **Bot check: Cloudflare Turnstile (group E),** where Next used Vercel's
    BotID. Rendered with `@marsidev/react-turnstile`, the React library
    Cloudflare's docs recommend. `getTurnstileToken()`
    (`src/lib/turnstile.tsx`) mounts a fresh widget in `<TurnstileHost>`
    (in the providers) right before each signed-out match, waits for its
    token and removes it: tokens are single-use and last 300 seconds. Nothing
    loads until the first signed-out match. `appearance: "interaction-only"`,
    so most visitors see nothing; when Turnstile wants a click, the host
    shows the widget in a small card at the bottom ("One quick check before
    matching your repo.").
  - The server (`src/server/turnstile.ts`) checks the token with siteverify
    (secret, token, `CF-Connecting-IP`, 10s timeout) and that its `action`
    is `repo_match`, before anything is spent. A refusal is Next's
    `BOT_REFUSED`, which the UI shows as its sign-in prompt; siteverify
    unreachable returns `SIGNED_OUT_UNAVAILABLE` (same prompt), as Next
    refused when BotID threw. No `TURNSTILE_SECRET_KEY` means no check, as
    Next skipped BotID off Vercel, so set it on every real deployment.
  - Cloudflare's test keys answer siteverify with no `action`
    (`metadata.result_with_testing_key`), so the action check is skipped
    for those only. `.env.local` carries the always-pass test pair
    (`1x0000…AA`); tested locally with it (a match ran), with the
    force-interactive site key `3x0000…FF` (the card appeared), and with
    the always-fail secret `2x0000…AA` (refused with `repo_match_bot`).
  - Errors Cloudflare's client-side error table marks retryable (`300*`,
    `600*`, `110600`, `110620`, `200500`) are left to Turnstile's own retry,
    capped by the 60-second wait; any other error gives up at once.
  - **Tested live on workers.dev (Dec 8 2026):** a signed-out match in a
    normal browser passed with no visible check and returned results, the
    Worker logging no Turnstile warning. The in-app browser pane can never
    pass: Turnstile reports `600010` ("bot behavior detected") because the
    pane is driven by automation, so its two runs reached the server without
    a token and were refused with `repo_match_bot`. Test real-key behaviour
    in a normal browser, not the pane.
  - **Real keys:** a Turnstile widget in the Cloudflare dashboard (Managed
    mode) for the deployed hostnames (now `skillbundle.joncorone.workers.dev`
    and `localhost`). The site key for builds is in `.env.production.local`
    (gitignored; Vite reads it only for `vite build`, ahead of `.env.local`,
    so local dev keeps the test keys). Its site key is
    `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, a build variable baked into the
    browser bundle (so a deploy built with the test key would run the test
    widget); its secret is the Worker secret `TURNSTILE_SECRET_KEY`. Add the
    real domain to the widget's hostnames at the switch.
    Group C too: `/bundle/$id`, `/settings`, `/dev` and `/dev/add-skill`.
    Group D too: robots.txt, the sitemaps, the manifest, the icons, every OG
    image and the analytics proxy (see below). `/api/skills-token` stays on
    Vercel by design (see "skills.sh tokens after leaving Vercel").
- **Signed-in pages without a server session (group C).** On Next these
  read the Clerk cookie on the server and rendered per visitor. Here the
  server still never reads a session, so:
  - **Redirects are `beforeLoad` checks on Clerk's browser state**
    (`src/lib/auth-gates.tsx`), copying `proxy.ts`: `/settings` and `/dev/*`
    send a signed-out visitor to `/sign-in?redirect_url=...`, and the
    sign-in, sign-up and reset pages send a signed-in visitor on. This is
    TanStack's documented pattern (the "Authentication" how-to and the
    router context guide): the state lives in the router context
    (`context.auth`), routes throw `redirect()` from `beforeLoad`, and
    `AuthStateSync` calls `router.update` (what `<RouterProvider context>`
    does) plus `router.invalidate()` when Clerk's state changes. On the server
    the state is always "unknown", so no check fires and the pages stay the
    same for everyone. TanStack's own examples read the session on the server
    instead, which makes every page `private, no-store`; that is the
    trade-off this avoids.
    - A signed-in visitor on an auth page goes to its `redirect_url` (checked
      same-origin), else `/`. `proxy.ts` always sent `/`; following
      `redirect_url` means that signing in on the page, which also re-runs the
      check, agrees with the form's own redirect. An earlier version
      redirected from a component effect and had two bugs this pattern
      avoids by design: a loop that kept wrapping `/sign-in?redirect_url=` in
      itself, and a race that sent you home instead of back after signing in.
    - These are convenience, not the security boundary (TanStack's docs say
      the same of `beforeLoad`): Convex checks the caller (`assertAdmin`,
      bundle ownership) and the settings server functions check a Clerk
      token, so a page shell reached signed out shows nothing private.
  - **Bundle page:** `src/server/bundle-page.ts` reads the bundle without a
    token, so it returns what any visitor may see: a public bundle (preloaded,
    with real `<head>` tags), or nothing for a private, missing or malformed
    one. **Never cached** (`uncachedPageHeaders`), like Next, which read the
    cookie and rendered per visit. An earlier version cached it a minute with
    an hour of stale-while-revalidate, which meant a bundle made private or
    deleted could still be served, contents included, to the first visitor
    after the change. The private switch is the bundle's only privacy control,
    so that was a leak. Purging a per-bundle tag on change would keep caching
    but still leaves a window of seconds, and needs Convex to reach the Worker.
    The cost is one Convex round trip per visit; in-app navigation usually
    hides it, because hovering a link fetches the data first. When the server saw nothing, the page asks
    Convex again from the browser once Clerk settles, so an owner still sees
    their private bundle (bundles start private). The HTML's title for a private
    bundle is "Bundle" (all the server can know); the page sets the tab title
    to the name once the browser has it, as Next showed the owner. Its OG
    image route (`/bundle/$id/og/$v`) came with group D.
  - **Settings sessions:** the Security tab's list and revoke were Next server
    actions. They are POST server functions now (`src/server/settings.ts`,
    behind the same import path via `src/shims/settings-actions.ts`): the
    browser sends its Clerk session token, the server verifies it with
    `@clerk/backend`'s `verifyToken` (pinned to this site's origin) before
    calling Clerk's API, and revoke checks the session belongs to the caller.
    The Worker needs `CLERK_SECRET_KEY` (`wrangler secret put`).
  - `/dev` and `/dev/add-skill` show a signed-in non-admin the site's 404,
    as Next does (fixed during the e2e work, see "E2E tests").
- **Files Next serves by convention (group D).** Each is a server route
  that reuses the Next file's own code where it can:
  - **robots.txt** (`src/routes/(meta)/robots[.]txt.ts`) calls
    `app/robots.ts` and writes it out as Next does, plus `/_serverFn/` in
    every disallow list: TanStack's data calls, what `?_rsc=` was on Next. On
    workers.dev, Cloudflare's account-level "managed robots.txt" (AI content
    signals) was served while the Worker had none; with ours in place it no
    longer appears. Check that setting on the real zone at the switch, where
    it may be prepended to ours.
  - **Sitemaps:** the index and `/sitemap-0.xml` to `/sitemap-6.xml`, as
    server routes, which is TanStack's SEO guide's approach. One route per
    file, as on Next: the guide's prefix/suffix param (`sitemap-{$id}[.]xml`)
    works under any other path, but at the top level the router ranks the
    `/$org/` index route first, so `/sitemap-0.xml` reached the org page. They call `lib/sitemap-files.ts` unchanged. Files are
    cached a day, stale up to a week, untagged, matching `cacheLife("days")`.
    A new entry in `SITEMAP_FILES` needs a route in both apps. "Production"
    (the full walk) is any build here (`src/shims/deployment-env.ts`).
    Measured on workers.dev against dev Convex: file 3 is 395 KB and took 4s
    cold, 0.16s from cache. Unmeasured: whether Workers Cache is shared
    between Cloudflare's data centres; if not, each one a crawler hits pays
    its own walk. Watch Convex bandwidth after the switch.
  - **Manifest and icons:** `/manifest.webmanifest` from `app/manifest.ts`,
    and `/favicon.ico`, `/icon.svg`, `/apple-icon.png` from `app/`, served
    by routes with the files bundled into the Worker. TanStack's documented
    home for static files is `public/`, but Next refuses a `public/` file
    with the same name as one of its `app/` metadata files. Move them to
    `public/` and delete these routes once Next is gone. The root
    route links them with the tags Next adds.
  - **OG images:** `next/og` is aliased to `src/shims/next-og.ts`, an
    `ImageResponse` on Satori's standalone build plus `@resvg/resvg-wasm`,
    both wasm binaries imported as compiled modules (`.wasm?module`), since
    Workers can't compile wasm from bytes. So `lib/og/` (every card's design)
    runs unchanged; only its font loader is swapped (`src/shims/og-fonts.ts`,
    fonts bundled as base64 and decoded on first use). Satori is pinned to
    0.29.0, the version `next/og` bundles; 0.64 also crashed on load reading
    `self.location.href`. Routes under `src/routes/(og)/` serve each card at
    its page's path plus `/opengraph-image` (no hash suffix, unlike Next's
    route-group URLs), and the bundle card at `/bundle/$id/og/$v`.
    `src/server/og-response.ts` renders the whole PNG before answering and
    maps Next's lifetimes onto Workers Cache: a year for the skill card, a
    day for cards that read Convex, a week for section cards. Pages emit
    `og:image` with its alt, type and size and `twitter:image`
    (`src/lib/og-meta.ts`); the root sets the site-wide card and a page with
    its own overrides it. The Worker grew to 5.8 MB gzipped (resvg is about
    1 MB of it), under the 10 MB paid limit.
  - **Analytics:** OpenPanel's React setup (openpanel.dev/docs/sdks/react):
    one `OpenPanel` instance from the `@openpanel/web` package
    (`src/lib/openpanel.ts`), started from `src/providers.tsx`. OpenPanel has
    no TanStack SDK and says React apps don't need one. This differs from
    Next, whose `@openpanel/nextjs` component writes the script-tag install:
    an inline `window.op` queue plus a separate download of the SDK
    (`op1.js`, through `/api/op/s` so ad blockers wouldn't match the name).
    Here the SDK is in the app's own JavaScript (about 3 KB gzipped, the
    same code), so there is no file left to block and `/api/op/s` is gone.
    - Same options as Next: screen views only (the SDK turns on only what is
      passed), events through `/api/op` (`apiUrl`). Production builds with a
      client id only; otherwise no instance at all. Not `disabled: true`,
      which queues events in memory instead of dropping them. The
      constructor does nothing on the server, so the module-level instance
      is safe in a server render.
    - `track()` in `lib/analytics.ts` (7 callers) uses Next's `window.op`
      global, which no longer exists here, so `@/lib/analytics` is aliased
      to `src/shims/analytics.ts`, which sends through the instance. Delete
      it with the Next app and make the instance the only path.
    - The beacon proxy (`src/routes/api/op/$.ts`) stays: OpenPanel's
      ad-blocker docs say to write it yourself outside Next ("Implementing
      Proxying for Any Framework", whose example "mimics the logic used in
      our Next.js SDK"). It is that handler without `next/server`, with the
      same header allowlist, so the browser's cookies never reach the
      vendor. The visitor IP comes only from `CF-Connecting-IP`.
    - Tested with a placeholder client id in a local production build: an
      in-app navigation sent a `screen_view` with the new path through
      `/api/op/track`, and no SDK file was downloaded.
      `NEXT_PUBLIC_OPENPANEL_CLIENT_ID` is empty in `.env.local`, so the
      workers.dev build sends nothing; the switch-over build needs the real
      id.
- **Fallback font (group E).** On Next, `next/font/local` generated a
  metric-matched Arial for the sans (DESIGN.md section 3: Arial, generated
  from the file, never hand-written, straight after the real family). Here
  `fontaine` (unjs; `FontaineTransform.vite` in `vite.config.mts`) does the
  same: it reads the `@font-face` in `src/fonts.css`, measures
  `allo-latin.woff2` and writes an "Allo fallback" face (Arial,
  `size-adjust` 105.04%, ascent 92.23%, descent 22.96%). Because the stack
  is a CSS variable, its docs say to name the fallback there by hand
  (`--font-app-sans: "Allo", "Allo fallback", ...`). The mono face gets
  none, as on Next (no metrics for Google Sans Code).
  - Measured in the dev server at 1280px, comparing element positions with
    Allo against each fallback: home, `/vercel-labs` and pricing now don't
    move at all (before: up to 4 elements by 1px); a skill page's long
    SKILL.md still rewraps, 9 elements above the fold moved (before: 23),
    largest jump 82px (before: 90px).
  - Allo has optical sizes (large text is drawn tighter) and a fallback can
    only carry one `size-adjust`, so the match is close at body sizes (0.6%
    to 1.9% wider at 14-16px) and loose at headings (13.5% wider at 36px+,
    against 6.9% for Segoe UI). No heading in the pages above rewrapped
    because of it. Don't hand-tune a second face for headings: DESIGN.md
    rules out hand-written metrics.
- **E2E tests (group E).** `pnpm e2e:start` runs the existing Playwright
  suite against the Start staging build (`playwright.start.config.ts`:
  `start:build:staging`, then `start:preview` on 127.0.0.1:3100; never
  production, since the signed-in tests write data). `pnpm e2e` still
  targets the Next app, which is what CI runs until the switch; then fold the
  Start config into `playwright.config.ts` and delete the Next branches.
  - **`instant()` for Start** (`e2e/instant.ts`): the specs import it from
    there instead of `@next/playwright`, and it picks the app from
    `E2E_APP`. For Start it holds every `/_serverFn/` request (loaders and
    hover preloads) for the length of the check, so whatever is asserted
    inside appeared without route data: on a click that is the route's
    `pendingComponent`; on a full load it is the server-rendered HTML.
    Checked with a throwaway probe: inside it the org page's rows never
    appeared, after it they did.
  - **Results, Dec 8 2026** (dev Convex, with `E2E_BUNDLE_ID=dev-feed-msknz5wx`
    and `E2E_HISTORY_PATH=/makieali/claude-code-engineer/architect/history`):
    Start 59 passed, 6 skipped; Next the same. The skips need data or config
    dev lacks (a curated well-known publisher, skill copies, an admin test
    user via `E2E_ADMIN=1`). On Windows set `E2E_HISTORY_PATH` from
    PowerShell: Git Bash rewrites a value starting with `/` into a path.
  - **What the first run found, all fixed in the app, not the tests:**
    - `/dev` and `/dev/add-skill` showed a signed-in non-admin the page
      heading and "You don't have access". Next's `verifyAdmin()` shows the
      404 instead, so the route doesn't admit it exists. `AdminOnly`
      (`src/lib/auth-gates.tsx`) now renders the site's 404 in place of the
      whole page, after the same shell (heading and skeleton) Next streamed.
    - Clicking into a skill showed only the masthead skeleton: TanStack
      renders the layout's `pendingComponent` alone while the layout's data
      loads, not the tab's. `SkillLayoutPending` now adds the tab body's
      skeleton, picked from the destination URL.
  - **One assertion differs by app:** the public bundle test. Next streamed
    a skeleton before the bundle's name; Start renders a public bundle on the
    server with its name in the first HTML, so for Start the test asserts the
    heading is already there.
- **Docs (group E, Dec 8 2026).** docs/architecture.md now describes the
  Start app. The Next app's guide moved to docs/architecture-next.md, which
  the 45 files outside `src/` that cite "docs/architecture.md §N" mean;
  delete it with the Next app.
  - **Found while writing it: route-level error pages were missing.** Next
    had `app/(main)/error.tsx`, `app/(auth)/error.tsx` and
    `app/global-error.tsx`; a throwing loader here showed TanStack's
    built-in message. Now ported (`src/lib/route-errors.tsx`, the router's
    `defaultErrorComponent` plus a root `errorComponent`); see
    docs/architecture.md §14.
  - **Checking that turned up a cache leak, now fixed.** A failed page
    render was a 500 that kept the route's own cache headers (a day for a
    listing). Worse, a GET server function that throws answers **200**
    with the error in the body, and the listing and catalog functions set
    their cache headers before reading Convex, so a Convex hiccup could
    cache an error for a day, and Workers Cache stores even a header-less
    200 for 2 hours by default. Fixed three ways: server functions set
    headers only after their data is in; `src/server.ts` sends
    `Cloudflare-CDN-Cache-Control: no-store` on every 5xx and on any
    response without that header. Checked on a local production build;
    the Start e2e suite still passes (59 passed, 6 skipped).
- **The site's own URL (`SITE_URL`).** Every canonical URL, `og:image`,
  robots.txt and sitemap needs it absolute. Builds read `VITE_SITE_URL` from
  the mode's file (required, an https origin; `START_SITE_URL` until Dec 9
  2026, and a build variable once Workers Builds deploys); the dev server uses its own address, now on port
  3200 by default. Before this, builds took `.env.local`'s
  `NEXT_PUBLIC_SITE_URL`, the Next dev server's `http://localhost:3000`, so
  every deployed canonical and og URL pointed there.
- **URL state needed its own nuqs adapter and plain search params.** nuqs
  keeps the search box, filters, compare list and repo URL in the address
  bar, and needs an adapter per router. The stock `nuqs/adapters/tanstack-router`
  navigates with `to: path + query`, and TanStack cleans `to` as a path:
  `?repo=https://github.com/a/b` became `https:/github.com/a/b` (Match repo
  rejected its own sample), and routes with a dynamic segment can get a second
  query string. Both are known and open upstream as of nuqs 2.10.3
  (github.com/47ng/nuqs/issues/1602, /1590).
  - `src/shims/nuqs-adapter.tsx` is our adapter, on nuqs's documented
    custom-adapter API (`nuqs/adapters/custom`). It writes the finished URL to
    the router's history directly. Ported from the stock 2.10.3 adapter: the
    pending-navigation guard (#1433) and a `getSearchParamsSnapshot` (#1636).
    Not ported: clearing nuqs's queued writes on back/forward, which needs
    nuqs internals (`resetQueues`) a custom adapter can't import. The gap is
    pressing back within the ~50ms a write is still queued.
  - **Switch back to the stock adapter once #1602 and #1590 are fixed,** and
    delete ours.
  - The router reads and writes search params as plain strings
    (`src/lib/plain-search.ts`, a documented TanStack option: "Custom Search
    Param Serialization"), because its default JSON handling turns `?page=2`
    into a number and re-spells shared links. Written with nuqs's
    `renderQueryString`, the encoding Next's links use.
  - Cosmetic, same as Next (see the comment in
    `app/(main)/compare/compare-content.tsx`): on some full page loads the
    address bar ends up percent-encoded (`https%3A%2F%2F...`) until the next
    in-page update. Harmless; not chased.
  - nuqs is 2.10.3 for both apps (upgraded Dec 8 2026; the Next app's search,
    repo toggle and compare behave the same).
- **`next/link`'s `onNavigate`** is now handled by the shim (the quick-look
  sheet closes itself with it when you open the full page).
  Also the three listing pages: org (`/$org`), repo (`/$org/$repo`) and
  well-known site (`/site/$source`). Their markup moved into
  `components/listing-pages.tsx`, which the Next pages now render too.
  Every tab reads the one cached server call, so switching tabs fetches
  nothing. Each async Next tab component was split into a loader and a plain
  `...View` component both apps render. Copies is untested with data: the dev
  Convex deployment has no copy relationships.
- **Shims instead of edits.** `vite.config.mts` aliases `next/link`,
  `next/navigation`, `next/cache`, `next/error`, `next/dynamic`,
  `convex/nextjs`, `server-only` and `@clerk/nextjs` to `src/shims/` or
  `@clerk/react`, so shared components run unchanged. Each shim covers only
  what this app uses. Replace them with direct imports once Next is gone.
- **Clerk is browser-only.** No server code reads a session, so every page can
  be cached once for everyone.
- **One data call per skill page.** `src/server/skill-page.ts` is a GET server
  function returning everything the page renders, with code blocks
  pre-highlighted as HAST (React elements can't be serialised). Hard loads run
  it in the render. Client navigation fetches it, and that response carries
  the same cache headers and `Cache-Tag` as the page, so one purge clears both.
- **Cache headers** (`src/server/cache-headers.ts`):
  `Cloudflare-CDN-Cache-Control: public, max-age=604800,
stale-while-revalidate=2592000` for Workers Cache, and `Cache-Control: public,
max-age=0, must-revalidate` for browsers.
- **Purge:** `src/routes/api/revalidate.ts` keeps the Next route's request
  contract and purges by tag in batches of 100.
  - **Dev Convex calls it (group E, Dec 8 2026).** The dev deployment's
    `SITE_REVALIDATE_URL` points at
    `https://skillbundle.joncorone.workers.dev/api/revalidate`, with the same
    `REVALIDATE_SECRET` as the Worker (from `.env.local`). Nothing in Convex
    changed: `convex/lib/revalidate.ts` already sends the request the route
    expects. Tested end to end: with two skill pages cached,
    `npx convex run pageRevalidation:clearNow` for one made only that one
    miss, and a `{"tag":"skill-sync"}` request with the secret made a cached
    listing miss; a wrong secret gets 401. Crons don't run on dev, so the
    10-minute drain doesn't fire there by itself.
  - **Production (since the switch, Dec 9 2026):** production Convex's
    `SITE_REVALIDATE_URL` was already `https://skillbundle.dev/api/revalidate`,
    so it needed no change: the same URL now reaches the Worker, whose
    `REVALIDATE_SECRET` was copied from Convex. Tested:
    `npx convex run pageRevalidation:clearNow --prod` for one skill made that
    cached page miss once, then hit again. The URL must stay the canonical
    host: the client refuses redirects so the secret can't follow one.
- **Each deploy starts the cache empty (tested Dec 8 2026).** As Cloudflare's
  docs say, each Worker version keys its own entries (`cross_version_cache` is
  off). Tested by caching four pages, deploying, and checking every 20s for
  12 minutes: from the first check (27s after `wrangler deploy`) every
  response came from the new version, and no copy cached by the old one was
  ever served. Responses carry `X-Worker-Version` (src/server.ts, the
  `CF_VERSION_METADATA` binding), which is how that was told apart.
  - **Switchover window:** right after a deploy, the previous version can
    still answer some requests for a few minutes, from its own cache. That is
    what served a stale 404 for `/dashboard` and `/sign-up` after the group A
    deploy (checks started the moment `wrangler deploy` returned). It was
    briefly misread as the cache surviving the deploy, and a purge-after-deploy
    step was added and then removed once the test above disproved it.
  - **Version skew during the switchover (found Dec 8 2026).** For a few
    minutes after a deploy, requests from one browser land on the old and
    the new version at random (seen with `X-Worker-Version`: alternating
    request by request; 10-40s in our tests, Cloudflare's docs say "up to a
    few seconds"). So a page from one version can ask for JS files only the
    other has, and get a 404. Vercel solves this with skew protection;
    Cloudflare documents it as "version skew"
    (developers.cloudflare.com/workers/versions-and-deployments/version-skew/).
    - **What made it worse, now fixed:** a missing `/assets/...` file fell
      through to the app, whose router read it as an org/repo page and cached
      that 404 for a day under the listing policy. The file then stayed
      "missing" for everyone. `src/server.ts` now answers any `/assets/`
      request that reaches the Worker (meaning the file isn't there) with a
      plain `no-store` 404, so the next request can find it.
    - **Each deploy carries the previous release's files** (Cloudflare's own
      recommended fix). `pnpm start:deploy:*` runs
      `scripts/keep-previous-assets.mjs` between build and deploy: every
      release publishes its own file list at `/asset-manifest.json`, and the
      next build downloads whatever it lacks from the live site and ships it
      too. The new list names only the new build's files, so exactly one
      previous release is carried and nothing piles up. It fetches from the
      live site rather than a saved local build so it works the same from
      Workers Builds, whose clean machines keep no previous output. Tested by
      deleting 5 files from a build: all 5 came back byte-identical. It never
      fails a deploy; on any problem it warns and ships the new build alone.
      Covers new pages asking for old files (the new version has both) and
      tabs left open from before a deploy. It can't make the OLD version
      serve NEW files; that last gap closes when the switchover ends.
    - **Stronger tools, for later** (need the real domain proxied by
      Cloudflare: they use Transform Rules, which don't run on workers.dev):
      - **Version affinity:** a Transform Rule sets the
        \`Cloudflare-Workers-Version-Key\` request header (from the visitor's
        IP, or a cookie the Worker sets on first visit), and every request
        with the same key goes to the same version. Ends mixing for a
        visitor. Mainly worth it with gradual deployments (\`wrangler versions
        deploy\` at a percentage), where both versions serve for hours.
      - **Version overrides:** each release appends its own version ID to its
        asset URLs (\`/assets/x.js?__worker_version=<id>\`, from the
        CF_VERSION_METADATA binding), and a Transform Rule turns that into a
        \`Cloudflare-Workers-Version-Overrides\` header, so every file is
        fetched from the version that built the page. Only two versions can
        be in a deployment, and the rule's allowed-ID list must be kept in
        sync. Overkill until gradual deployments are in use.
  - **Emergency purge:** `pnpm start:purge:<worker>` (`POST /api/revalidate
{"all": true}`, reading `WORKER_URL` and `REVALIDATE_SECRET` from the
    env files). Not part of deploys.
  - **Not kept across deploys, on purpose:** old builds' JS files 404 after a
    deploy (checked), so a page cached across versions would load broken.
    Every page is rebuilt on its first visit after a deploy, as on Vercel,
    but a miss here costs only CPU and Convex reads, not a cache write fee.
- **Found on the way:** Workers resolve the `browser` export condition, so
  `esm-env` reports "browser" on the server and number-flow touched
  `HTMLElement` during SSR. A shim checks for `window` instead.
- **Local dev doesn't emulate Workers Cache**, so the hit rate and purges can
  only be measured on a real deploy.
- **Bundle:** 3.5 MB gzipped for the Worker (2.4 MB with the Overview alone,
  3.1 MB after the tabs, 3.5 MB after Shiki 4 and `@pierre/diffs` 1.7.3).
  Under the 10 MB Workers Paid limit, over the 3 MB Free one. The biggest
  single piece is the history diff viewer (`skill-history-diff`, ~200 KB
  gzipped), which only ever runs in the browser. Keeping it out of the server
  bundle is the obvious cut: a Vite rule that gives the SSR build a stub for
  `components/skill-history-diff.tsx`. **Deferred (Dec 8 2026)** until size
  matters: it saves ~6%, gains no speed (the Worker never runs it), and the
  rule is invisible from the component and silently stops matching if the
  file is renamed. Revisit once the remaining routes are ported and the real
  size is known.
- **Shiki 4 (Dec 2026).** The diff viewer's `@pierre/theming` imports the
  `horizon-bright` theme, which `@shikijs/themes` has from 4.0. The app pinned
  Shiki 3.22, so both Next and Vite needed an alias. Upgrading removed both
  aliases and the second Shiki copy.
- **Listings cache for a day, tagged `skill-sync`.** They show install
  counts, which change daily, so they keep Next's `cacheLife("days")` (fresh
  a day, stale up to a week) and the catalog-wide `skill-sync` tag that
  Convex already pings after the sync, curated refresh and reconcile. One
  purge clears every listing; verified on workers.dev that it leaves skill
  pages cached. Unported top-level URLs (`/official`, `/pricing`, ...) land
  on the org route and 404 until they get routes of their own.
- **Well-known index:** a well-known Overview needs the site's skills-index
  probe result to show an install command. It rides in the cached skill page
  call, so it lives a week with the page (on Next: days, under the
  catalog-wide `skill-sync` tag). The probe runs weekly, so no worse.
- **Each page's HTML carries the full skill data** for the browser to pick
  up (SKILL.md text and the highlighted code tree), tabs included. That is
  9-21 KB gzipped per page, so it was left alone. If it grows, split the
  heavy fields into an Overview-only query.
- **Not yet ported (spike-era list, updated Dec 8 2026):** every route,
  OG images, the fallback font and OpenPanel are now ported (see "Branch
  status"), and so is the e2e suite (`pnpm e2e:start`, see "E2E tests").

### Deploying from GitHub (Workers Builds)

Cloudflare's equivalent of Vercel's Git integration is **Workers Builds**:
connect the repo, and every push builds and deploys on Cloudflare's machines
(developers.cloudflare.com/workers/ci-cd/builds/). **Set up Dec 9 2026 for
the production Worker only**: production branch `master` (it was
`tanstack-start` until the merge, the same day), preview builds off, build cache on, the 13 build
variables below, and the watch paths below. The staging Worker is still
deployed by hand (`pnpm deploy:staging`); branch previews are
deliberately not set up (TODO.md "Branch testing and previews").

- **First build failed on letter case.** `@hugeicons/core-free-icons` 4.3.4's
  `dist/esm/index.js` imported six icon files with the wrong case
  (`./Grid2x2CheckIcon.js` for `Grid2X2CheckIcon.js`, ...). Windows
  resolves that; Linux build machines don't (`UNRESOLVED_IMPORT`), even
  though we use none of the six. Fixed by updating to 4.4.0. A local build
  on Windows can't catch this class of bug; our own imports are covered by
  TypeScript's case-consistent file names check, dependencies only by the
  Linux build.
- **Watch paths are judged per push, not per commit.** A push of a
  docs-only commit plus an empty commit is one push that changed only docs,
  so it is skipped. An empty push on its own always builds.
- **The Cloudflare GitHub app must have access to the repo** (GitHub >
  Settings > Applications > Cloudflare Workers and Pages). Without it,
  pushes produce no build and no commit status at all.
- **Checked after the first successful build** (version 4115b4d0): every
  public value in the deployed bundle matches `.env.production.local`,
  search answers with the deployed key and collection, and the main pages
  return 200.

**Setup** (Worker > Settings > Builds > Connect):

- **Worker name** in the dashboard must match the Worker being built
  (`skillbundle-production` for production), or the build fails.
- **Build command:** `pnpm start:build:production && node scripts/keep-previous-assets.mjs`.
  **Deploy command:** `npx wrangler deploy` (the default). Not
  `pnpm start:deploy:production` as the deploy command: it builds again, and Cloudflare
  warns about building twice.
  **Since the move to the cf CLI (Dec 2026)** the deploy command is
  `npx cf deploy --prebuilt --mode production`; Wrangler can't deploy a
  Vite plugin v2 build. Current commands: docs/architecture.md §17.
- **Production branch** (Branch control): pushes to it deploy the live
  Worker: `master`, since the merge (Dec 9 2026). It was `tanstack-start`
  while the migration was on that branch.
- **Other branches:** only built if "Enable Preview Builds" is on. They get a
  separate preview URL (`npx wrangler preview` by default) and never touch
  production. Note `keep-previous-assets` would carry production's files into
  a preview, which is harmless.
- **pnpm and Node:** picked up automatically (`packageManager: pnpm@10.12.1`
  in package.json via Corepack; Node 24 by default).

**Variables, in two places:**

- **Build variables** (Settings > Build > Build variables and secrets) are
  only visible to the build. Vite writes every `VITE_*` value into the
  site's code at build time, so each one in `.env.production.local` must be
  set here, with `CLOUDFLARE_ENV` coming from the committed
  `.env.production`. The build names any that is missing, so the first
  build is the check. Plus `WORKER_URL` for `keep-previous-assets`.
- **Runtime secrets** (Settings > Variables and Secrets, or
  `wrangler secret put`) stay where they are: `GITHUB_TOKEN`,
  `REVALIDATE_SECRET`, `REPO_MATCH_SECRET`, `CLERK_SECRET_KEY`,
  `TURNSTILE_SECRET_KEY`. The build doesn't need them.

**Skipping builds** (the `scripts/vercel-ignore-build.mjs` equivalent):
Settings > Build > Build watch paths. Include `*`, exclude `*.md`, `tests/*`,
`e2e/*`, `plans/*`, `reviews/*`, `.github/*`, `vitest.config.ts`,
`playwright.config.ts`, `playwright.start.config.ts`. A wildcard may only sit at the start or end of a rule.
A push with 0 changed files, or 3000+ files or 20+ commits, always builds.

**Worth knowing:**

- Each build starts clean. The build cache keeps only the pnpm store, not
  `dist`, which is why `keep-previous-assets` fetches the previous release
  from the live site. The docs don't say builds can make outbound requests;
  installing packages needs them, so it should work, but check the first
  build's log for "carried N of N previous files".
- Workers Paid includes 6,000 build minutes a month ($0.005/min after), 6
  builds at once, 20-minute limit per build.
- Convex still deploys separately (`npx convex deploy`), as on Vercel today.
- When production moves over, disconnect Vercel's Git integration, or every
  push keeps building there too.

### Spike measurements (Dec 8 2026, `skillbundle.joncorone.workers.dev`)

Deployed with `pnpm start:deploy` (now `start:deploy:staging`) against the **dev** Convex deployment, which
has the real catalog. Timings are from one machine on a home connection.

| Request                                    | Cache miss    | Cache hit   |
| ------------------------------------------ | ------------- | ----------- |
| Skill page, hard load (time to first byte) | 0.4 to 1.1 s  | 60 to 90 ms |
| Skill page data, client navigation         | 430 to 750 ms | 12 to 25 ms |

- **Workers Cache works with the headers as written.** `CF-Cache-Status`
  goes MISS then HIT, and `Age` counts up.
- **Purge by tag works.** `POST /api/revalidate` with one skill's tag turned
  the next request into a MISS, then it was cached again.
- **Uploading a secret also starts a new version,** and so an empty cache.
- **Worker startup time:** 23 ms.
- The bundled TanStack deployment doc (`start-client-core/skills/start-core/
deployment/SKILL.md`) and Cloudflare's TanStack Start guide describe the
  same setup. Cloudflare's adds `env` from `cloudflare:workers` for bindings
  and a custom entry for cron and queue handlers. Neither mentions Workers
  Cache.

**Problem found and fixed: a failed side fetch was cached with the page.**
GitHub rate-limits unauthenticated calls from Cloudflare's shared IPs, so the
star count came back empty and was cached for a week with the rest of the
page. On Next, `loadStars` gave failures a one-hour life of their own, which
whole-page caching can't do. Fixed by:

- setting `GITHUB_TOKEN` on the Worker (`wrangler secret put`), so failures
  are rare;
- caching a page built while the star fetch failed for **an hour instead of a
  week** (`short` in `src/server/cache-headers.ts`), so the next rebuild
  retries GitHub. The page and its data call get the same headers.

Stars stay in the cached HTML. The alternative, a separate cached call for
stars loaded in the browser, was built (commit `1a6bc5c`) and then dropped: it
took stars out of the HTML, added a request per view, and needed its own
browser lifetimes, because a browser holding a failed answer kept hiding the
stars after the edge had a good one. With the token set, rebuilding a whole
page now and then is the cheaper trade.

**Verified live (Dec 8 2026).** Cloudflare strips the edge header, so
responses also carry `X-Cache-Policy: week | hour`, which it passes through.
With `GITHUB_TOKEN` set to a junk value (GitHub then answers 401), both
pages and the client-navigation data call came back without stars, marked
`hour`, and cached (MISS, then HIT). With the real token restored they were
`week` with stars. Not checked: Cloudflare actually expiring an `hour` entry
after an hour. That relies on Cloudflare honouring the header, as its docs
say it does.

The general rule for the port: anything on a page that can fail or change on
its own schedule either shortens the page's lifetime when it fails, or moves
into its own cached call.

### skills.sh tokens after leaving Vercel

The relay is already separate from the app. Convex reads the relay's address
from `SKILLS_TOKEN_URL` (`convex/lib/skillsAuth.ts`) and fetches a token about
once an hour. Moving it means:

1. A tiny Vercel project with only `app/api/skills-token/route.ts`, OIDC
   Federation on, and `SKILLS_TOKEN_SECRET` set.
2. `npx convex env set SKILLS_TOKEN_URL https://<new-project>.vercel.app/api/skills-token --prod`.

If the relay breaks, the legacy key keeps the sync running, and the `/dev`
"skills.sh API auth" panel shows which credential is in use.

Two things to check first:

- **The token will name the new project.** Its `sub` claim is
  `owner:…:project:…:environment:…`, and skills.sh checks it. It probably
  accepts any project, since a relayed token from off Vercel was accepted in
  Aug 2026, but that is untested. Point a dev Convex deployment at the new
  project before switching prod.
- **Which plan.** ~24 calls a day costs nothing either way. Hobby's terms are
  for non-commercial use, and SkillBundle has paid plans, so it is probably
  not allowed. Keeping Pro for this alone costs $20/mo, which wipes out most of
  the saving.

The plan was to stay on the legacy key and build the mini project only if
skills.sh retired it.

**Done instead, Dec 9 2026, the day of the switch.** The relay is
`skills-token-relay/`, a dependency-free function (it reads the token from the
`x-vercel-oidc-token` header Vercel sends every function call), deployed by
hand with `pnpm deploy:relay` to the **same** Vercel project the Next app used.
That keeps the token's `sub` unchanged, so the "will skills.sh accept a new
project" question never came up. The project's Git connection was removed so
pushes don't build this repo there. Production Convex's `SKILLS_TOKEN_URL` is
`https://skillbundle-jon-dev.vercel.app/api/skills-token`; after the switch,
a manual `refreshToken` stored a token and a `syncHot` run used it with no
rejection. The plan question above still stands.

## Sources

- [TanStack Start 1.0 is Stable](https://tanstack.com/blog/tanstack-start-1-0)
- [TanStack Start vs Next.js](https://tanstack.com/start/latest/docs/framework/react/start-vs-nextjs)
- [Server Components guide](https://tanstack.com/start/latest/docs/framework/react/guide/server-components)
- [ISR guide](https://tanstack.com/start/latest/docs/framework/react/guide/isr)
- [TanStack issue #7527: ISR can't work on Cloudflare as documented](https://github.com/TanStack/router/issues/7527)
- [TanStack PR #8518: correct the ISR cache deployment guidance](https://github.com/TanStack/router/pull/8518)
- [Cloudflare blog: Workers Cache](https://blog.cloudflare.com/workers-cache/)
- [Cloudflare docs: Workers Cache configuration](https://developers.cloudflare.com/workers/cache/configuration/)
- [Cloudflare docs: Workers Cache limitations](https://developers.cloudflare.com/workers/cache/limitations/)
- [OpenNext Cloudflare caching](https://opennext.js.org/cloudflare/caching)
- [OpenNext issue #1458: 500 after revalidateTag expire 0](https://github.com/opennextjs/opennextjs-cloudflare/issues/1458)
- [OpenNext issue #1369: PPR holes never resume](https://github.com/opennextjs/opennextjs-cloudflare/issues/1369)
- [OpenNext PR #1318: Cache Components on workerd](https://github.com/opennextjs/opennextjs-cloudflare/pull/1318)
- [vinext issue #1335: segment prefetch protocol](https://github.com/cloudflare/vinext/issues/1335)
- [vinext issue #1453: use cache revalidate broken](https://github.com/cloudflare/vinext/issues/1453)
- [Railway pricing](https://railway.com/pricing) and [Railway CDN](https://docs.railway.com/networking/cdn)
- [Cloudflare docs: Workers Cache purge](https://developers.cloudflare.com/workers/cache/purge/)
- [Next.js issue #99335: ISR cache controls grow without bound](https://github.com/vercel/next.js/issues/99335)

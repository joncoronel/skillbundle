# TanStack Start + Cloudflare Workers Architecture Guide

How the app is built: TanStack Start on Cloudflare Workers, with Cloudflare's D1 as
the database. The site is public and has no accounts; Cloudflare
Access guards the one admin page, `/dev`.

> This guide describes the app as it runs now. Until Dec 9 2026 Skillpeep
> was a Next.js app on Vercel; why it moved, what was measured and how the
> port went are in docs/tanstack-start-migration.md. History appears here
> only where it explains a decision. Accounts, billing and bundles were removed
> Dec 2026 (plans/011-remove-accounts.md), and so was Convex, the backend until then
> (plans/012-move-off-convex.md).

## Stack

| Layer      | Tech                                               | Role                                                                |
| ---------- | -------------------------------------------------- | ------------------------------------------------------------------- |
| Frontend   | TanStack Start 1.170 + TanStack Router, React 19   | Server-rendered routes, loaders, server functions, hover preloading |
| Build      | Vite 8.4 + `@cloudflare/vite-plugin`               | Builds the Worker and the browser bundle; `pnpm dev` runs workerd   |
| Hosting    | Cloudflare Workers (Paid) with Workers Cache       | One Worker serves every page; a tiered cache sits in front of it    |
| Database   | Cloudflare D1, R2 and Vectorize                    | The catalog, raw SKILL.md files, and the vectors for repo matching  |
| Jobs       | A second Worker, `jobs/`, on Cloudflare Workflows  | Everything scheduled (docs/skill-lifecycle.md)                      |
| Admin auth | Cloudflare Access, checked with `jose`             | Sign-in for `/dev` before the Worker runs (§3)                      |
| Data layer | TanStack Query                                     | One cache for route loaders and what the browser loads later        |
| URL state  | nuqs (our own TanStack adapter)                    | Search box, filters, compare list and repo URL in the address bar   |
| Bot check  | Cloudflare Turnstile (`@marsidev/react-turnstile`) | Repo matching only                                                  |
| Analytics  | OpenPanel (`@openpanel/web`)                       | Screen views and a few events, through our own proxy                |

### Key dependencies

```text
@tanstack/react-start   @tanstack/react-router   @tanstack/react-router-ssr-query
@cloudflare/vite-plugin   cf
jose                                   # checks the admin's Access token (§3)
@tanstack/react-query
nuqs
@marsidev/react-turnstile
@openpanel/web
satori@0.67.1   @resvg/resvg-wasm      # OG images (§1, "OG images")
fontaine                               # metric-matched fallback font
```

The library docs that matched the installed versions were the ones used for
this port: TanStack Start ships its own under
`node_modules/@tanstack/*/skills/` and `.../docs/`. Read those, or Context7,
before relying on memory. Both Start and Workers Cache move quickly.

---

## 1. Rendering and caching

### Guiding principles

1. **Whole pages are cached once for everyone.** Workers Cache stores a
   route's full HTML at Cloudflare's edge, keyed by URL, and serves it without
   running the Worker. There is no partial prerendering: a page is cached
   whole or not at all. That works because nothing on a cached page differs
   between visitors.
2. **The server never reads a session.** The one signed-in area is `/dev`, and
   its data loads in the browser from `/dev/api/` (§3). This is what keeps rule 1
   true, and it is the single most important constraint in the app: a server
   function or loader that reads a cookie or token makes its page per-visitor,
   and then it can't be cached.
3. **Each page's server data is one GET server function, cached like the
   page.** On a hard load it runs inside the render. On a client navigation
   the browser calls it over HTTP, and Workers Cache answers that call from
   its own entry with the same lifetime and tag as the page. One purge clears
   both.
4. **Misses are cheap, so we don't fight them.** A cache hit costs one
   Workers request. A miss costs Worker CPU and the database reads the page
   needs. There is no per-write fee, so crawler traffic costs close to
   nothing, which was the main reason for the move.

### How a request is served

```text
Hard load (first visit, a link, a crawler)
  Workers Cache HIT  -> cached HTML, Worker never runs
  MISS               -> Worker: route loaders run (server functions in-process,
                        reading D1) -> HTML streams -> stored per the route's
                        headers()

Client navigation (a click inside the app)
  hover/intent       -> router loads the route's code and runs its loader in
                        the browser; the loader calls the GET server function
                        -> Workers Cache answers from the data call's own entry
  click              -> data usually there already; otherwise the route's
                        pendingComponent shows at once (defaultPendingMs 0)
```

Router defaults are in `src/router.tsx`: `defaultPreload: "intent"`,
`defaultPreloadStaleTime: 0` (React Query decides freshness, not the router),
`defaultPendingMs: 0` and `defaultPendingMinMs: 0` (the skeleton appears at
once, never after Start's 1-second default).

**Chrome on Android holds the first frame after a `pushState` for 300 to
400ms,** and anything animating at that moment freezes with it. The router
writes the URL before it renders, so every push navigation waits that long to
show anything: a revisited skill tab reached the screen at 540-777ms, a skill
tapped from a list at 768ms (Galaxy S25 Ultra, Chrome 158). `replaceState` is
not held (20-31ms). Desktop Chrome, mobile emulation included, does not hold
the frame, so a desktop browser cannot show it. Moving the URL write after the
paint fixed it (157-161ms and 144ms), but only by patching
`window.history.pushState` underneath the router's history and reading its
private state, so that was dropped. The old Next.js app had the same hold.
The home page's search writes with `push` once, when it leaves the big box, and with
`replace` for everything typed after that.

### Route inventory

Policies are the four functions in `src/server/cache-headers.ts`, plus OG
images (`src/server/og-response.ts`). "Week", "day" and so on are how long the
edge treats an entry as fresh; each also serves stale while it refreshes.

| Route                                                         | Policy                    | Tag                        | Server data                                                                                                          |
| ------------------------------------------------------------- | ------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `/$org/$repo/$skillId`, `/site/$source/$skillId`              | week, or hour (see below) | `skillPageTag(source, id)` | `getSkillPage` (`src/server/skill-page.ts`): skill, audits, relations, stars, well-known index, pre-highlighted code |
| `/$org`, `/$org/$repo`, `/site/$source`                       | day                       | `skill-sync`               | `getOrgListing` / `getSourceListing` (`src/server/listings.ts`)                                                      |
| `/` (home)                                                    | day                       | `home-popular`             | `getHomePopular` (`src/server/catalog.ts`): the first 30 popular skills; search and more pages load in the browser   |
| `/official`                                                   | day                       | `skill-sync`               | `getCuratedOwners`                                                                                                   |
| `/skills`, `/skills/$category`                                | day                       | none (Typesense-backed)    | `getCategoryCounts` / `getCategorySkills`                                                                            |
| `/privacy`, `/terms`, `/compare`, `/add`, `/dev`              | week ("static")           | none                       | none; anything live loads in the browser                                                                             |
| `/robots.txt`, `/sitemap.xml`, `/manifest.webmanifest`, icons | week ("static")           | none                       | `src/server/robots.ts`, `src/server/manifest.ts` and the icon files in `src/assets/`                                 |
| `/sitemap-0.xml` ... `/sitemap-6.xml`                         | day                       | none                       | `src/lib/sitemap-files.ts`                                                                                           |
| OG images (`.../opengraph-image`)                             | year, day or week         | none                       | `src/lib/og/` (see "OG images")                                                                                      |
| `/api/revalidate`                                             | POST, not cached          |                            | the purge endpoint (§1, "Purging")                                                                                   |
| `/api/skill-file/$hash`                                       | year                      | none                       | a raw SKILL.md from R2, for history diffs                                                                            |
| `/api/op/$`                                                   | not cached                |                            | OpenPanel beacon proxy                                                                                               |

"Static" pages carry no tag because they only change on a deploy, and every
deploy starts the cache empty (see "Deploys").

A URL that matches no route gets `defaultNotFoundComponent` in
`src/router.tsx`: the site's 404 inside the main layout, header included.

### The cache headers

Three headers do the work, and the comments in `src/server/cache-headers.ts`
are the canonical explanation:

- **`Cloudflare-CDN-Cache-Control`** is what Workers Cache obeys. Cloudflare
  strips it before the browser sees it. Example (a skill page):
  `public, max-age=604800, stale-while-revalidate=2592000`.
- **`Cache-Control`** is for the browser: `public, max-age=0,
must-revalidate`, so the browser always checks back and a purge shows on the
  next visit. The exception is `/api/skill-file/$hash`, which a browser keeps for a
  year: what a hash stands for never changes.
- **`Cache-Tag`** is what a purge matches. Tags must be printable ASCII; an
  invalid tag is dropped silently, so `skillPageCacheHeaders` leaves it off
  when it wouldn't survive and the page relies on its lifetime instead.

Plus **`X-Cache-Policy`** (`week`, `hour`, `day`, `static`, `year`, `live`, `none`),
which exists only because Cloudflare strips the edge header. It is cached with
the page, so a HIT tells you which policy the entry was stored under.

Three rules that are easy to get wrong:

- **Never use `s-maxage`.** On Workers it turns stale-while-revalidate off.
  TanStack's own ISR guide shows `s-maxage` with SWR, which doesn't work here
  (TanStack issue #7527, still open in Dec 2026).
- **Routes set headers in two places,** and both must agree. The route's
  `headers()` sets the page's; the server function calls
  `setResponseHeaders` for its own data call. A route that changes one and not
  the other caches its HTML and its navigation data for different lengths of
  time.
- **A server function sets its headers only after its data is in.** One that
  throws still answers **200**, with the error in the body. Headers set
  before a failed read would cache that error for as long as the
  page. `src/server/listings.ts`, `catalog.ts` and `skill-page.ts` all await
  first and call `setResponseHeaders` last.

**Nothing is cached unless the code says so.** Workers Cache stores a 200 with
no cache headers for 2 hours by default ("Omitting Cache-Control is not the
same as opting out of the cache", in Cloudflare's Workers Cache docs). So
`src/server.ts` sends `Cloudflare-CDN-Cache-Control: no-store` on any response
that doesn't set it, which covers a failed server function, and on every 5xx,
which covers a failed page render (the route's own headers would otherwise
cache it).

### Purging

`POST /api/revalidate` (`src/routes/api/revalidate.ts`) is what the jobs Worker calls
to purge:

- Shared secret in `x-revalidate-secret`, compared in constant time
  (`src/lib/shared-secret.ts`). 401 without it, and fail-closed when the Worker
  has no `REVALIDATE_SECRET`.
- `{"tag": "home-popular" | "skill-sync"}` purges one shared tag;
  `{"tags": [...]}` purges up to 500 skill-page tags, in calls of 100.
  `{"all": true}` purges everything (`pnpm purge:staging` / `pnpm purge:production`, emergencies only).
- Workers Cache purges always run at the Free-tier rate limit, on every plan:
  5 requests a minute (burst 25), 100 tags each. A failed batch returns 503,
  and the jobs Worker keeps it queued and retries.

Who calls it:

- **Skill pages** carry only their own tag. The jobs Worker queues a skill
  whenever something its page shows changes (`jobs/src/queue-pages.ts`) and sends the
  queue every 10 minutes (`jobs/src/live.ts`). Install counts,
  rank and the sparkline are **not** in the cached page; they load live in the
  browser (`src/hooks/use-live-insights.ts`), so the daily sync doesn't need to
  clear every skill page. Never put a daily-changing field in `getSkillPage`. The one
  exception is the "another skill has this name too" line: it carries no
  number, a week-old answer is harmless, and loading it live would push the
  install command down.
- **Listings and `/official`** carry `skill-sync`, and **home** carries
  `home-popular`. The daily sync purges both once the leaderboard is in, and again at
  its end.

The production jobs Worker's `SITE_REVALIDATE_URL` is
`https://skillpeep.dev/api/revalidate`, and its `REVALIDATE_SECRET` has to match the
site Worker's. The staging one sends nothing (`LIVE_EFFECTS` off). The URL must be the
canonical host: the client refuses redirects so the secret can't follow one.

### When part of a page fails: shorten the whole page

A whole-page cache can't give one piece its own lifetime (Next's `cacheLife`
could). The skill page's GitHub star count is the case that forced this:
when the fetch fails, `getSkillPage` returns `starsFailed`, and both the page
and its data call are cached for **an hour** instead of a week, so the next
rebuild retries GitHub. The Worker has a `GITHUB_TOKEN` so this is rare.
The count itself is cached per repo in the Workers Cache API for a day (a
failure for 15 minutes), in `src/server/github-stars.ts`, because every
uncached page used to ask GitHub: ~107,000 calls on Dec 11 2026, mostly from
crawlers, against a 5,000-an-hour limit.

The general rule: anything on a page that can fail or change on its own
schedule either shortens the page's lifetime when it fails, or moves out of
the cached page into the browser (as install counts did).

### Cached HTML must be right for a week

A cached page is shown to everyone until it is purged or expires. So:

- **No relative times in server-rendered output.** "3 hours ago" baked into a
  page cached for a week is wrong within the hour, and it mismatches the
  browser's render at hydration. Use `formatDate` on the server, or render the
  relative time in the browser after hydration. (`timeAgo` in `src/lib/utils.ts`
  reads `Date.now()`.)
- **Nothing per-visitor.** No cookie, header or token may change what the
  server renders (rule 2 above). The visitor IP is read only in the uncached
  POST server functions (repo match, adding a skill, the analytics proxy).

### Expensive on the client usually means move it to the server

A skill's version list is part of `getSkillPage`,
cached with the page, rather than a request from the browser for a section most readers never scroll to. Deferring keeps the cost and adds
a loading phase. Work that is genuinely per-interaction stays lazy: the diff
viewer only loads when someone asks what changed
(`src/components/file-history.tsx`).

Code blocks in SKILL.md are highlighted on the server (`src/server/
highlight-html.ts`) and sent as one HTML string per block, which
`src/components/markdown-content.tsx` injects with `dangerouslySetInnerHTML`
(the safety rule is in that server file). Until Dec 2026 they went as HAST and
were turned back into React elements in the browser; packing that tree into
the page and rendering it cost about 90 ms of CPU per Overview render, against
~9 ms for Shiki itself.

### Compare stays a query parameter

`/compare?skills=...` is one static page whose columns load in the browser.
Comparison combinations are high-cardinality, order-sensitive and rarely
revisited, so caching a page per combination would fill the cache with pages
nobody loads twice. Adding or removing a column is a URL update with no
navigation.

### Server functions that aren't page data

These run per request and are never cached:

- **Repo matching** (`src/server/repo-match.ts`). Visitors get a small daily
  per-IP allowance, counted in D1. It checks a Turnstile token with
  siteverify (`src/server/turnstile.ts`, action `repo_match`), reads the IP
  from `CF-Connecting-IP` only (on Workers, `x-forwarded-for` is whatever the
  visitor sends) and HMACs it into an opaque visitor key (`src/lib/visitor-key.ts`).
  Then it matches (`shared/repoMatch.ts`), with the skills' vectors in Vectorize and the
  limits in D1 (`src/server/d1/repo-match.ts`, `match-limits.ts`).
  The browser side is `getTurnstileToken()` in `src/lib/turnstile.tsx`: a
  fresh invisible widget per match, mounted by `<TurnstileHost>`, which shows
  a small card only when Turnstile wants a click. The demo repo skips the check
  and the allowance. Refusals are returned, not thrown.
- **Adding a skill** (`src/server/add-skill.ts`), two of them: one reads which skills are
  in a repo, the other asks for some of them. The same bot check and visitor key, with the
  action `add_skill` and allowances of their own. A repo is always read again from GitHub,
  never taken from the browser. What happens to a request: docs/skill-lifecycle.md
  "Added by hand".

  The site has no `/api/skills-token`. The Vercel OIDC relay for the skills.sh
  sync has to run on Vercel, so it is its own one-function Vercel project,
  `skills-token-relay/`, deployed by hand with `pnpm deploy:relay` (its
  README.md).

### OG images

`src/lib/og/image-response.ts` is an `ImageResponse` on Satori's standalone build
(pinned to an exact version, since its layout shifts between releases: compare
every card when moving it) and `@resvg/resvg-wasm`, both wasm files imported as compiled
modules (`.wasm?module`), since Workers can't compile wasm from bytes. Every
card's design lives in `src/lib/og/`. Their font loader, `src/lib/og/fonts.ts`,
bundles the font files into the Worker (`?inline`, since a Worker has no disk)
and decodes them on the first card an isolate renders.

Routes under `src/routes/(og)/` serve each card at its page's path plus
`/opengraph-image`.
`src/server/og-response.ts` renders the whole PNG before answering (so a failed
render can't be cached as a 200 with a broken body) and maps lifetimes onto
Workers Cache: a year for the skill card (it reads nothing but the URL), a day
for cards that read the database, a week for section cards. Pages emit their
`og:image` tags through `src/lib/og-meta.ts`.

### Deploys and version skew

- **Each deploy starts the cache empty.** Each Worker version keys its own
  entries (`crossVersionCache` is off in `cloudflare.config.ts`, on purpose: an
  old page would ask for JS files the new build doesn't have). Uploading a
  secret also makes a new version.
- **For a few minutes after a deploy, old and new versions both answer,**
  request by request. Responses carry `X-Worker-Version` (`src/server.ts`) so
  you can tell them apart.
- **Each deploy carries the previous release's files.** `pnpm deploy:*` (and
  the Workers Builds build command) runs `scripts/keep-previous-assets.mjs` between build and deploy: it
  downloads whatever the live site's `/asset-manifest.json` lists and the new
  build lacks. So a page from either version finds its JS.
- **A missing `/assets/` file gets a plain, uncached 404** from `src/server.ts`
  rather than reaching the router, which once read `/assets/x.js` as an org
  page and cached that 404 for a day.
- **Browsers keep `/assets/` files for a year** (`public/_headers`). Workers
  serves static files with `max-age=0, must-revalidate` by default, so until
  Dec 2026 every page load re-asked for every JS, CSS and font file. Vite
  names everything there by content hash, so a changed file gets a new URL.

Local dev doesn't emulate Workers Cache, so hit rates and purges can only be
checked on a real deploy.

---

## 2. Loading states

### `pendingComponent` is the instant shell

There are no prebuilt shells (Next's App Shells). The instant state is each
route's `pendingComponent`, shown at once on a client navigation while
the loader runs (`defaultPendingMs: 0`). Every route with a loader has one,
except home, whose first-page data is usually already in the React Query
cache. A hard load never shows it: the server renders the real page.

A skill's page is one route per URL shape, and both use `src/lib/skill-routes.tsx`. Its
loader makes one call, `skillPageQuery`, which has the highlighted SKILL.md in it too.

**Wrap every `pendingComponent` in `withPendingScrollReset`**
(`src/lib/pending-scroll.tsx`). The router scrolls to the top only on
`onRendered`, after the real page renders, so a bare skeleton opens at the
old page's scroll position: tap a link far down a list and the skeleton sits
above the viewport. The wrapper scrolls up as the skeleton commits when the
path changes; on Back the router still restores the saved position when the
page renders.

### Keep the skeleton in step with the page

**Restructuring a page means updating its `pendingComponent` in the same
change.** Nothing catches the drift: the e2e guards check a shell appears
instantly, not that it looks like the page. A stale skeleton reads to users
as one skeleton being replaced by a second, different one.

- Most skeletons are exported beside the view they stand in for
  (`SkillPageSkeleton` in `src/components/skill-page.tsx`), so a change to one sits next
  to the other.
- **Wrap the type scale, don't hardcode heights.** A bar inside
  `<div className="text-4xl md:text-5xl"><Skeleton className="h-[1em]" /></div>`
  tracks the real line box at every breakpoint.
- **Don't reserve space for conditional UI.** If a block usually renders
  nothing, a skeleton for it shifts the page for most visitors.

### URL reads don't suspend

On Next, every URL reader sat in a `<Suspense>` whose fallback drew the
page's default state, because reading search params or the pathname suspended
during the prerender. Here the server renders with the real URL, our nuqs
adapter reads it synchronously, and `useLocation` reads the router's store,
so URL reads never suspend and those boundaries are gone (Dec 2026). Don't add
one around a URL reader: its fallback would never show. A `<Suspense>` is for
something that really suspends.

---

## 3. Admin sign-in (`/dev`)

Nobody signs in to the public site. The one private page is `/dev`: how the last daily
sync went and a button to start one, the review of held sources
(docs/skill-lifecycle.md), and a few counts.

Cloudflare Access guards it. It is a setting in Cloudflare's dashboard, not code: a
request for `skillpeep.dev/dev`, or anything under it, gets Cloudflare's sign-in page
before our Worker runs, and only the admin's email address is let through. After that Cloudflare adds a signed token
to each request.

- **The page is an empty shell,** the same for everyone and cached like any other. What
  it shows comes from `/dev/api/...`, which `src/server.ts` answers before the app.
- **The boundary is `handleAdmin`** (`src/server/admin/api.ts`): one check, before it
  looks at which action was asked for. The Worker also answers on addresses Access
  doesn't guard (preview.skillbundle.dev, workers.dev), so it verifies the token itself:
  signed by our Access team, for this application, not expired. A new admin action goes
  in that switch. Don't make one a server function: those live under `/_serverFn/`,
  which Access doesn't cover.
- `ACCESS_TEAM` and `ACCESS_AUDIENCE` in `cloudflare.config.ts` name the team and the
  application. They aren't secret. Without them, as on staging, nobody is an admin.
- Actions that change something also need the request to come from the site's own
  origin, because the sign-in is a cookie.
- `pnpm dev` skips the check, since there is no Access on localhost. What the
  page does there changes the staging database (`pnpm dev:local`: the local one).
- Tests: `tests/admin-gate.test.ts` (who is refused), `jobs/tests/admin.test.ts` (what
  the actions do), `e2e/no-accounts.spec.ts` (the built Worker refuses strangers).

---

## 4. Removed addresses

The account pages (`/pricing`, `/dashboard`, `/settings`, `/sign-in`,
`/sign-up`, `/bundle/...`) answer a 301 to `/` from `src/server.ts`, before the
app runs. Without that, `/pricing` would match the `/$org` route and look for a
GitHub org of that name. Their names stay in `RESERVED_ROOT_SEGMENTS`
(`src/lib/sitemap-entries.ts`).

A skill's old tabs (`/history`, `/stats`, `/security`, `/copies` under its page) answer a
301 to that part of the one page, `#history` and so on. Only a fourth path segment
counts, because a skill can itself be called `security`. robots.txt still blocks them
(`OLD_SKILL_TABS` in `src/lib/skill-urls.ts`), so crawlers don't ask for each skill five
times.

---

## 5. Router and providers

`src/router.tsx` creates one `QueryClient` per router, so a server render never shares
a cache with another request.
`setupRouterSsrQueryIntegration` connects React Query to the router, so data a
loader fetched on the server is in the browser's cache after hydration with no
refetch, and it supplies the `QueryClientProvider`.

```text
src/routes/__root.tsx   (shellComponent: <html>, <head> with HeadContent, fonts, icons)
  └─ <Providers>        (src/providers.tsx)
       └─ NuqsAdapter               (src/shims/nuqs-adapter.tsx, §10)
            └─ ThemeProvider        (next-themes, disableTransitionOnChange)
                 └─ ToastProvider / AnchoredToastProvider / TooltipProvider
                      ├─ {routes}
                      └─ <TurnstileHost />   (§1, repo match)

src/routes/_main.tsx  └─ src/pages/main-layout.tsx
     └─ ExplorerStateProvider (the search in the address: the header and the home page share it)
          └─ header, <main>, footer, GlobalSelectionBar
```

Notes:

- **Analytics** starts from `src/lib/openpanel.ts`, imported by the providers:
  one `OpenPanel` instance (production builds with a client id only), screen
  views only, events through `/api/op`. `track()` in `src/lib/analytics.ts` sends
  named events through that instance.
- **Our own analytics** (github.com/joncoronel/analytics) runs next to it: one
  script tag in the root document (`src/routes/__root.tsx`), in the production
  build for skillpeep.dev only. The script and its messages use `/hi_/*`, which a
  Cloudflare route on skillpeep.dev sends straight to the analytics Worker (its
  `cloudflare.config.ts`), so that path never reaches this app. `track()` doesn't
  send to it yet.
- **`ThemeProvider disableTransitionOnChange`**: next-themes briefly applies
  `* { transition: none !important }` while setting the theme class,
  including at hydration. Anything animating in the first frames after
  hydration gets eaten by it, which is why `SelectionBar` defers its entrance by
  two animation frames (§9).
- **`GlobalSelectionBar`** lives in the main layout, so the same instance (and
  its open or collapsed state) persists across navigations.
- **Fonts:** the sans (Allo) is self-hosted (`src/fonts.css`, preloaded from
  the root `head()`), with an "Allo fallback" face that `fontaine` generates
  at build time (Arial with measured `size-adjust`), so text keeps its size
  while Allo loads. The mono (Google Sans Code) comes from Google Fonts.

---

## 6. Layout, header and landmarks

The main layout is `src/pages/main-layout.tsx`, rendered by
`src/routes/_main.tsx`. It renders the skip link, the header, **one**
`<main id="main-content" tabIndex={-1}>` around the page, the footer and the
selection bar.

- **Pages must not render a `<main>` of their own.** `e2e/landmarks.spec.ts`
  asserts exactly one visible `<main>` per route, before and after the
  network settles.
- `tabIndex={-1}` lets the skip link move focus, not just scroll.
  `scroll-mt-24` keeps the target clear of the sticky header. The link is a
  plain `<a href="#main-content">`, a same-document fragment jump.
- Not-found pages render inside the main layout too: `_main.tsx`'s
  `notFoundComponent` for a missing skill or org, and the router's
  `defaultNotFoundComponent` for a URL no route matches. Both render
  `src/pages/not-found.tsx`.

---

### The search box and its two scenes

The site has one search box, `src/components/search-box.tsx`. On the bare home page it is
big and in the middle, with Peep on it. Everywhere else it is in the header. The logo is
always in the header.

- `src/lib/home-scene.ts` decides which. The results show when the address has a search,
  a filter or a repo, and also after getting there once, so emptying the box to type
  something else doesn't throw you back. The logo, Escape in an empty box, and Back do.
- `changeScene` (`src/lib/scene.ts`) makes the change in a view transition. What travels
  is marked `data-scene="search"`, and globals.css names it only while a
  change runs. **Never have two of one name on screen**, or the browser drops the whole
  transition. That is why the big box gives up its mark once it has scrolled away and
  the header shows its own.
- Over results, typing filters them. Anywhere else it suggests skills and publishers, and
  Enter goes to the results, where publishers are on the line over the list. Publishers
  have no documents in the search index: `searchPublishers` groups skills by owner, and
  `src/lib/search/publishers.ts` decides which are likely meant, so "pdf" doesn't offer a
  stranger called pdfnoodle. A GitHub link is a repo match. A bare `owner/repo` could be a search for a
  publisher, so that is only offered.

### Moving between pages

`src/lib/page-transition.ts` runs every move to another path in a view transition. The old
page fades out, the new one comes in 8px from below (from above on Back), and the name that
was clicked travels to become the page's title. Leaving or reaching the bare home page, the
search box travels too, and the Peep on it ducks. Changes to the address on one page (filters, the lists on
home) don't animate, and nor does anything with reduced motion.

- **A name that can travel has `data-title`, the path of its page.** It goes on links to a
  page and on that page's own title, and both must say the same thing. Two of one path on
  screen, or none, and the pages only fade.
- **It covers the skeleton as well as the page.** A click without a hover first usually
  shows the skeleton, so that is where the title travels to: `TitleSkeleton`
  (`src/components/page.tsx`) shows the clicked name at once. The router's own
  `defaultViewTransition` only covers the page, when the clicked name has already gone.
- **It wraps two of the router's methods,** `startViewTransition` and `startTransition`.
  The second isn't meant for this, and React's `<ViewTransition>` can't replace it: the
  router's store updates outside React transitions, which is all that component animates. If
  a router update changes either, pages still change but stop animating, and
  `e2e/page-transitions.spec.ts` fails.
- **A page that arrives while its title is travelling waits for it to land** (320ms from
  the start at most). The browser drops the whole transition if a travelling element is
  removed.
- The header and the selection bar are layers of their own, so they stay still. The header
  decides about its search box by the page on screen, not the address, which changes first.

---

## 7. The selection

A skill's plus button adds it to a list kept in this browser
(`src/lib/selection.ts`, localStorage key `skillbundle:selection`). The floating
`SelectionBar` copies one install command for all of them, or opens two or three
in `/compare`. Before copying it asks the site's own server whether a source is blocked, and the
database what base a well-known source installs from. Nothing is stored on a server.

---

## 8. Data fetching patterns

### Route data: a GET server function behind `queryOptions`

The pattern every cached route follows:

```ts
// src/server/listings.ts: runs on the Worker; sets its own cache headers
export const getOrgListing = createServerFn({ method: "GET" })
  .validator((org: string) => text(org, 100))
  .handler(async ({ data: org }) => {
    setResponseHeaders(new Headers(listingCacheHeaders()));
    return fetchQuery(api.skills.listRepoAggregatesByOrg, { org });
  });

// src/lib/listing-queries.ts: the React Query entry
export const orgListingQuery = (org: string) =>
  queryOptions({ queryKey: ["org-listing", org], queryFn: () => getOrgListing({ data: org }) });

// src/routes/_main/$org/index.tsx
export const Route = createFileRoute("/_main/$org/")({
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData(orgListingQuery(params.org)),
  headers: () => listingCacheHeaders(),
  head: ({ loaderData }) => /* title, description, canonical, og tags */,
  pendingComponent: withPendingScrollReset(OrgSkeleton),
  component: () => {
    const { data } = useSuspenseQuery(orgListingQuery(Route.useParams().org));
    return <OrgListView {...data} />;
  },
});
```

- The loader uses `ensureQueryData`, so the server's result travels to the
  browser through the SSR query integration, and a page seen earlier in the
  session reopens with no wait.
- Validate every server function's input: its URL is public, and a GET call
  is cacheable, so junk input should fail fast rather than fill the cache.
- A loader that finds nothing throws `notFound()`, which renders the 404
  inside the main layout.
- `head()` builds metadata from loader data. Pages whose head data doesn't
  depend on the loader declare a static `metadata` export beside their body
  in `src/pages/` (home, `/official` and `/skills` keep only a `metadata.ts`
  there), and the route's `head()` converts it with `pageHead`
  (`src/lib/page-head.ts`, beside `listingHead`, which builds the same tags).

### Reading the database

The queries are in `src/server/d1/`: `catalog.ts` for pages, `live.ts` for what the
browser loads later. Loaders return types from `src/lib/catalog-types.ts`. Every read is
public (§1, rule 2), and there is no per-function cache: the whole page is the unit of
caching. The SQL is tested in `jobs/tests/site-reads.test.ts`, against a real local
database.

`pnpm dev` and `pnpm preview` read the deployed staging database, because a local one
would be empty. That needs `cf auth login`.

### What the browser loads after the page

Install counts, compare, Trending and Hot, copies, similar skills and Quick look have one
definition each in `src/lib/live-queries.ts`: `useQuery(insightsQuery(ref))`. Each is a
GET server function (`src/server/live.ts`) that Workers Cache keeps for an hour, 10
minutes for Trending and Hot, or a day for similar skills (`liveCacheHeaders`). The popular list's later pages are
cached a day and cleared with the home page.

**Similar skills** (`src/server/d1/similar.ts`) are the nearest in Vectorize to the skill's
own vector, minus copies, namesakes and delisted ones. Under 500 installs that vector is in D1. A skill without a vector
(`shared/aiFloor.ts`) gets the most installed of its category. Local builds have no
Vectorize, so they always show the second kind.

### Search

The search box, the Category filter and the category pages use Typesense
(`docs/search-overhaul.md`).

---

## 9. Hydration-safe client state (localStorage etc.)

A cached page can never contain client-only state. Three rules keep that from
causing bugs:

1. **Reads of client-only state report the server's value during the
   hydration render.** `src/hooks/use-hydrated.ts` (`useSyncExternalStore`: false
   on the server and during hydration, true after) gates
   `useIsSkillSelected` / `useIsSelectionAtCap` in `src/lib/selection.ts`.
   The jotai selection atom uses `atomWithStorage(..., { getOnInit: false })`
   for the same reason. Without this, rows hydrate as added against
   server HTML that says they aren't and React re-renders the tree.
2. **State arriving after hydration should animate, not pop.** Row
   highlights use CSS transitions. `SelectionBar` mounts with `starting:`
   (`@starting-style`) classes plus a two-frame delay, because next-themes
   eats transitions in the first frames after hydration (§5).
3. **Expected pop-in is accepted, not hidden.** Selections appearing a beat
   after the cached page paints is the honest cost of cached pages plus
   localStorage.

---

## 10. URL state (nuqs)

nuqs keeps the search box, filters, compare list and repo URL in the address
bar. All parsers live in `src/lib/search-params.ts`, including the custom
`compareSkillsParser`.

```tsx
const [refs, setRefs] = useQueryState("skills", compareSkillsParser);
setRefs(next.length > 0 ? next : null); // null removes the param
```

Two pieces specific to TanStack Router:

- **Our own adapter** (`src/shims/nuqs-adapter.tsx`, on nuqs's documented
  custom-adapter API). The stock `nuqs/adapters/tanstack-router` navigates
  with `to: path + query`, and TanStack cleans `to` as a path, so
  `?repo=https://github.com/a/b` became `https:/github.com/a/b` (nuqs issues
  #1602 and #1590, open as of nuqs 2.10.3). Ours writes the finished URL to
  the router's history directly. Switch back to the stock adapter once those
  are fixed.
- **Plain-string search params** (`src/lib/plain-search.ts`, TanStack's
  "Custom Search Param Serialization" option). The router's default JSON
  handling turns `?page=2` into a number and re-spells shared links.

The server renders with the real URL, so a page loaded with `?q=x` comes back
already showing that state. Note that each distinct query string is its own
Workers Cache entry.

Cosmetic: on some full loads the address bar ends up
percent-encoded until the next in-page update. Harmless. The compare page's
"Copy link" builds links with `compareHref()`, so shared URLs are readable
regardless.

---

## 11. Billing

Removed Dec 2026. The site is free.

---

## 12. Request lifecycles

### Cached route (skill pages, listings, home, static pages)

```text
1. Workers Cache HIT: HTML served from the edge. Worker doesn't run.
   MISS: Worker runs the route's loaders (server functions in-process,
   reading D1), streams HTML, Workers Cache stores it per headers().
2. JS loads, React hydrates. React Query already holds the loader data.
3. Live parts resolve: install counts, and the selection from localStorage.
4. Later navigations: hovering a link preloads the route's code and data
   (the GET server function, usually a Workers Cache hit); a click renders
   at once or shows the pendingComponent.
```

### `/dev`

See §3.

---

## 13. User sync

Removed Dec 2026 with accounts.

---

## 14. Error handling

Three layers, the route ones in `src/lib/route-errors.tsx`:

| Layer  | Where                                                          | Catches                                 | Keeps visible                   |
| ------ | -------------------------------------------------------------- | --------------------------------------- | ------------------------------- |
| Root   | `errorComponent` on `src/routes/__root.tsx` (`RootRouteError`) | a failure in the providers themselves   | the document and its stylesheet |
| Route  | the router's `defaultErrorComponent` (`DefaultRouteError`)     | a loader or render throwing in any page | the layout: header, footer, bar |
| Region | `src/components/data-error-boundary.tsx`                       | one data region's subtree               | the whole page around it        |

- **Why the router default, not an `errorComponent` on `_main`.** TanStack
  gives every route its own error boundary, using `defaultErrorComponent`
  unless the route names one. A failing page is therefore caught by its own
  boundary, inside its parent layout, which is what keeps the header. A
  boundary on the `_main` layout would never see the error (the page's
  default catches it first), and if it did, it would replace the layout too.
- `DefaultRouteError` renders `src/pages/main-error.tsx`, over
  `src/components/route-error-body.tsx`. The main layout supplies `<main>`.
- **"Try again" is `router.invalidate()`, not the boundary's `reset()`.**
  TanStack's docs: `reset()` only clears the boundary and does not re-run the
  loader that failed. The error pages
  also reset React Query's error boundary on mount (TanStack's router + Query
  guide), since pages read data with `useSuspenseQuery`.
- **A failed page render is a 500 and is never cached** (§1, "The cache
  headers"). A failed server-function call on a client navigation is a 200
  with the error inside, also never cached.
- Checked Dec 8 2026 on a local production build with an org name over 100
  characters, which `getOrgListing`'s validator rejects: the hard load is a
  500 with `no-store` showing the error page inside the header and footer,
  with one `<main>`; a client navigation shows the same; "Try again" re-runs
  the call; navigating away recovers. Not triggered: the root page (no realistic way to make it fail on demand).

- **`DataErrorBoundary`** (`src/components/data-error-boundary.tsx`) is a
  plain class boundary. "Try again" uses the route pages' `useRetry`
  (re-running the route loaders) and then resets the boundary, which also
  resets when the pathname changes, since TanStack keeps the component mounted
  across a param change. The skill page
  wraps the Overview and each tab body in one. A boundary is only worth
  adding where the throwing component sits inside it; a loader's failure
  happens before any boundary in the page exists.
- `notFound()` is not an error: it renders the 404 component (§6).

---

## 15. E2E tests

Playwright over `e2e/**/*.spec.ts`, against the staging build on port 3100.
**`tests/` is vitest; `e2e/` is Playwright.** The globs keep the runners apart.

```bash
pnpm e2e          # build staging, serve it, run the suite
pnpm e2e:ui       # the same, in Playwright's UI
```

`playwright.config.ts` is the only config. Its web server is
`node e2e/seed.mjs && pnpm build:staging && pnpm preview --host 127.0.0.1 --port 3100
--strictPort`: the staging build, never production. It runs on a local database that
`e2e/seed.mjs` fills with a small made-up catalog (`LOCAL_CATALOG=1` in
`cloudflare.config.ts`), so it needs no account and no live data. A spec that needs a
skill in a certain state gets one there. Vectorize has no local version, so repo
matching doesn't work in this build. `--host 127.0.0.1`
because on Windows `vite preview` otherwise listens on `::1` only. Set
`E2E_BASE_URL` to run against a server that is already up instead.

CI (`.github/workflows/test.yml`) runs the suite on Node 24 after lint,
typecheck and unit tests. It is the only job that builds the app, so it is
also what catches a broken build. Search is the one thing that isn't
local: the `E2E_TYPESENSE_*` repository secrets point at it. Without them, as on a pull
request from a fork, the category spec skips and the run summary warns.

### What the specs guard

- `e2e/instant-navigation.spec.ts`: shells appear without waiting for data,
  on hard loads and client navigations, signed out.
- `e2e/landmarks.spec.ts`: exactly one visible `<main>` per route (§6).
- `e2e/search.spec.ts`: the search box moving between the page and the header, what the
  address says, and Quick look.
- `e2e/skill-history.spec.ts`: stepping through a skill's versions, and that each diff is
  the right way round.
- `e2e/skill-copies.spec.ts`, `e2e/share-metadata.spec.ts`,
  `e2e/floating-bar-clearance.spec.ts`: copies and the old tab addresses, link-preview
  tags, and the selection bar not covering page content.
- `e2e/no-accounts.spec.ts`: `/dev` is closed to strangers,
  and the removed addresses redirect (§4).

### `instant()`

The specs import `instant()` from `e2e/instant.ts`. It **holds every
`/_serverFn/` request** (loaders and hover preloads) for the length of the
callback, then releases them (held, not aborted, so nothing renders an error
boundary). So anything asserted inside appeared without route data: on a
click, that is the route's `pendingComponent`; on a full load, the
server-rendered HTML. It keeps the contract of `@next/playwright`'s
`instant()`, which the suite used on Next.

Things that bite:

- **Stale preview servers.** `vite preview` processes left on 3100 or 4173
  serve an old build to the next run. Check the port before trusting a result.
- **Roles don't match the JSX.** cubby-ui's `Button render={<Link/>}` yields
  `role="button"`. In a skill row the name is a real link, the row itself is a button
  ("Quick look at …"), and so is the plus ("Add …").
- **Assertions inside `instant()` use a long timeout** (`SHELL_TIMEOUT`). That
  doesn't weaken them: data is held for the whole scope, so waiting longer
  can't let it arrive.

---

## 16. How the code is organised

Two path aliases: `@/` is `src/`, `@shared/` is `shared/`, the rules the site
and the jobs Worker both use (AGENTS.md "Path aliases" says why `@/` must stay `src/`).

- **`src/routes/`** holds TanStack Router's file routes: loaders, `head()`,
  `headers()`, `pendingComponent`.
- **`src/pages/`** holds page bodies the routes render (they were the Next
  app's `app/` pages): the layout (`main-layout.tsx`), the error body
  (`main-error.tsx`), `not-found.tsx`,
  and one folder per page. A page's static head data is its `metadata`
  export, converted by `pageHead` (§8). A page's share card, when it
  has its own, is an `opengraph-image.tsx` beside it, served by a route in
  `src/routes/(og)/`. Home, `/official` and `/skills` render shared
  components from their routes, so their folders hold only `metadata.ts`
  (and `/official`'s share card).
- **`src/server/`** holds server functions and server-only helpers.
- **`components/`, `lib/`, `hooks/`** hold the shared code, used directly by
  routes and pages.

What replaced the Next APIs the shared code was written against:

| Need                  | Use                                                                                                            |
| --------------------- | -------------------------------------------------------------------------------------------------------------- |
| Links                 | `src/components/link.tsx`: TanStack Router's `Link` for `href` strings built at runtime, with `onNavigate`     |
| Navigation and params | TanStack Router's hooks directly (`useNavigate`, `useLocation`, ...), and `throw notFound()` in loaders        |
| Data error boundary   | `src/components/data-error-boundary.tsx`, retry via `router.invalidate()` (§14)                                |
| Share images          | `src/lib/og/image-response.ts`: `ImageResponse` on Satori + resvg wasm (§1, "OG images")                       |
| Server actions        | a server function the component imports directly: `src/server/repo-match.ts`                                   |
| "Is this a deploy?"   | `IS_PRODUCTION_DEPLOYMENT` in `src/lib/deployment-env.ts`, which is `import.meta.env.PROD`: any build, not dev |
| Analytics events      | `track()` in `src/lib/analytics.ts`, through the OpenPanel instance in `src/lib/openpanel.ts`                  |
| Server-only files     | `import "@tanstack/react-start/server-only"`: a production build fails if browser code imports one (§17)       |

One small shim remains in `src/shims/`: **`nuqs-adapter.tsx`**, our nuqs adapter for
TanStack Router (§10), imported by `src/providers.tsx`.

---

## 17. Building and deploying

There are two Workers, built from the same code (`cloudflare.config.ts`,
which returns one or the other by Vite mode):

| Worker                   | Data and sign-in            | Address                                                                            |
| ------------------------ | --------------------------- | ---------------------------------------------------------------------------------- |
| `skillbundle` (staging)  | staging database, no admin  | skillbundle.joncorone.workers.dev (and start.skillbundle.dev)                      |
| `skillbundle-production` | production database, Access | skillpeep.dev, and preview.skillbundle.dev (same cache). skillbundle.dev redirects |

| Command                                        | Does                                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------------- |
| `pnpm dev`                                     | Vite dev server in workerd, port 3200 (`.env.development.local`)            |
| `pnpm build:staging`                           | Staging build (`.env.staging.local`)                                        |
| `pnpm build:production`                        | Production build (`.env.production.local`)                                  |
| `pnpm preview`                                 | Serves the last build locally                                               |
| `pnpm deploy:staging`                          | Build, carry the previous release's files, `cf deploy --prebuilt` (staging) |
| `pnpm deploy:production`                       | The same for the production Worker                                          |
| `pnpm purge:staging` / `pnpm purge:production` | Purge that Worker's whole cache (emergencies)                               |
| `pnpm deploy:relay`                            | Deploy `skills-token-relay/` (the skills.sh OIDC relay) to Vercel           |
| `pnpm deploy:jobs:staging` / `:production`     | Deploy the jobs Worker (`jobs/`), by hand only                              |

**Environment variables** follow TanStack Start's and Cloudflare's docs. The
full notes are at the top of `vite.config.mts`.

- **Public values are `VITE_*`,** read with `import.meta.env.VITE_*`
  (typed in `src/vite-env.d.ts`). Vite writes them into the code at build
  time, so they are visible to anyone: never put a secret in one.
- **One Vite mode per Worker, one file per mode:** `.env.development.local`,
  `.env.staging.local`, `.env.production.local` (all gitignored). Each sets
  `VITE_SITE_URL`, the site's own https origin (canonical URLs, `og:image`,
  robots.txt, sitemaps); the dev server uses its own address.
- **The mode also picks the Worker.** The Cloudflare Vite plugin passes it
  to `cloudflare.config.ts` as `ctx.mode`: `production` is
  `skillbundle-production`, anything else the staging Worker. The build
  records its mode in `.cloudflare/output/v1/config.json`, and
  `cf deploy --prebuilt --mode <mode>` refuses a build of another mode.
  (Until Dec 2026 a committed `.env.production` set `CLOUDFLARE_ENV`;
  Vite plugin v2 and cf ignore that variable.)
- **`.env` and `.env.local` may hold no `VITE_` value.**
  Vite reads them in every mode, so a dev value there would reach production
  wherever the production file lacks that key. `.env.local` holds only local
  secrets:
  `TURNSTILE_SECRET_KEY` (the always-pass test key) for the dev server, and
  the like.
- **The build refuses to run** if a `VITE_` value the code reads is unset,
  if `.env`/`.env.local` hold public values, or if a production build has a
  Turnstile test key. The names are
  collected from the source, so there is no list to keep current. Outside
  production a few may be empty (`OPTIONAL_OUTSIDE_PRODUCTION` in
  `vite.config.mts`): the OpenPanel id, which turns analytics off, and the
  three Typesense values, without which search reports itself unconfigured
  (CI's e2e job relies on that when its Typesense secrets are absent).
- **Vite is 8.4.2 (rolldown 1.4.0) and must stay at least that.** Fourteen
  `lib/` files carry `import "@tanstack/react-start/server-only"`, so a
  production build fails if browser code imports one. On older Vite
  (8.0.11, rolldown 1.0.0-rc.18) that check crashed the build instead of
  reporting (TODO.md, "Server-only protection").
- **Worker secrets** (`cf workers secrets update <NAME> --worker <worker>`), set on
  each Worker: `REVALIDATE_SECRET`, `REPO_MATCH_SECRET`,
  `TURNSTILE_SECRET_KEY`, `GITHUB_TOKEN`. No `VITE_` prefix.
- **`WORKER_URL` and `REVALIDATE_SECRET`** in the mode files are for the
  deploy and purge scripts only; Vite ignores names without the prefix.
- **The e2e suite builds staging,** never production.
- **Size:** the Worker is about 5.8 MB gzipped (resvg is about 1 MB),
  under the 10 MB Workers Paid limit.
- **Deploying from GitHub** (Workers Builds) is on for the production
  Worker: a push to the production branch builds and deploys it, with the
  public `VITE_` values as Cloudflare build variables, and build watch paths
  that skip pushes changing only docs, tests or tooling. Staging is deployed
  by hand. Details: "Deploying from GitHub" in docs/tanstack-start-migration.md.
- **Workers Builds commands since the move to cf (Dec 2026).** Build
  command: `pnpm build:production && node scripts/keep-previous-assets.mjs`.
  Deploy command: `npx cf deploy --prebuilt --mode production`. The deploy
  command is set in the dashboard (Worker `skillbundle-production` >
  Settings > Build), not in the repo. Its old default, `npx wrangler deploy`,
  can't deploy a Vite plugin v2 build, so it had to be changed by hand when
  this landed. `--prebuilt` deploys the build the build command made,
  carried files included; without it cf builds again and drops them.
- **The cf CLI replaced Wrangler (Dec 2026).** Wrangler commands map to:
  `wrangler deploy` → `cf deploy` (here always `--prebuilt` after
  `vite build`), `wrangler secret put` → `cf workers secrets update <NAME>
--worker <worker>`, `wrangler tail` → `cf observability tail --worker
<worker>` (it streams Workers Logs, which `observability` turns on),
  `wrangler versions upload` → `cf workers versions create`,
  `wrangler check startup` → `cf workers check`. cf has its own sign-in
  (`cf auth login`); it doesn't reuse Wrangler's. Cloudflare's map:
  developers.cloudflare.com/cf/wrangler/reference/.

---

## File structure (architecture-relevant)

```text
src/
  router.tsx                # clients per router, defaults (preload, pending 0), plain search, 404
  server.ts                 # Worker entry: redirects (§4), X-Worker-Version, uncached 404 for missing /assets/,
                            #   no-store on 5xx and on anything without an edge cache header
  providers.tsx             # Nuqs → Theme → Toast/Tooltip, TurnstileHost
  fonts.css                 # Allo @font-face (fontaine adds "Allo fallback")
  routes/
    __root.tsx              # document, head (fonts, icons, site OG card)
    _main.tsx               # src/pages/main-layout.tsx + not-found
    _main/
      index.tsx official.tsx skills/       # catalog pages, day cache
      $org/ site/$source/                   # listings (day, skill-sync) and skill pages (week, per-skill tag)
      dev/                                   # the admin page (§3)
      compare.tsx privacy.tsx terms.tsx      # bodies in src/pages/, static week cache
    (og)/                   # OG image server routes
    (meta)/                 # robots, sitemaps, manifest, icons
    api/revalidate.ts       # Workers Cache purge by tag (the jobs Worker calls it)
    api/skill-file.$hash.ts # a raw SKILL.md from R2, for history diffs
    api/op/$.ts             # OpenPanel beacon proxy
  server/
    cache-headers.ts        # the four cache policies; read before changing any lifetime
    skill-page.ts listings.ts catalog.ts   # GET server functions (page data)
    d1/                                      # the queries behind all page data
    repo-match.ts turnstile.ts               # POST server function and its bot check
    og-response.ts highlight-html.ts openpanel-proxy.ts sitemap-file.ts sitemap-index.ts
    static-file.ts robots-txt.ts robots.ts manifest.ts
  lib/
    selection.ts            # the skill selection (§7)
    route-errors.tsx        # DefaultRouteError (router default), RootRouteError (§14)
    skill-routes.tsx        # everything both skill URL shapes share
    home-scene.ts scene.ts  # where the search box is, and how it gets there (§6)
    page-transition.ts      # how one page turns into the next (§6)
    skill-page-query.ts listing-queries.ts catalog-queries.ts   # queryOptions per server function
    page-head.ts og-meta.ts                 # head() builders
    plain-search.ts openpanel.ts turnstile.tsx
  pages/                    # page bodies, layouts, error bodies, not-found (§16)
  shims/                    # nuqs-adapter (§16)
  assets/                   # favicon, icon, apple-icon (served from (meta)/ routes)

components/ lib/ hooks/     # shared code
shared/                     # rules the site and the jobs Worker both use
jobs/                       # the jobs Worker; see docs/skill-lifecycle.md
e2e/
  seed.mjs                  # the made-up catalog the suite runs on (§15)
  instant.ts                # instant(): holds /_serverFn/ requests (§15)
  instant-navigation.spec.ts landmarks.spec.ts skill-history.spec.ts ...
playwright.config.ts        # e2e against the staging build on 127.0.0.1:3100
vite.config.mts             # env modes and build checks (§17), aliases (§16), fontaine, Cloudflare + Start plugins
src/vite-env.d.ts           # types for the VITE_ values
cloudflare.config.ts        # the two Workers (staging, and production by Vite mode), Workers Cache on
scripts/
  keep-previous-assets.mjs  # carries the previous release's files into each deploy
  purge-workers-cache.mjs   # pnpm purge:staging / purge:production
```

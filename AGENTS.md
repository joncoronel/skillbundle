# AGENTS.md

This file is the primary guidance for AI coding agents (Claude Code, Codex, etc.)
working in this repository. It is the single source of truth — `CLAUDE.md` just
imports this file.

## Project Overview

SkillBundle is a public directory of AI coding assistant skills. It syncs the skills.sh catalog and adds search, filters, comparison, GitHub repo matching, security audit results, and a change history for each skill. It is free and has no accounts (removed Dec 2026, plans/011-remove-accounts.md). See PRODUCT.md for the product context and positioning, and docs/architecture.md for the routes.

## Roadmap & ideas

Things we want to build, ideas, and parked decisions live in [TODO.md](TODO.md).
Check it for planned work and deferred decisions, and add to it rather than letting
ideas get lost in chat.

## Commands

- `pnpm dev` — Vite dev server in workerd, port 3200 (`.env.development.local`)
- `pnpm build:staging` / `pnpm build:production` — build the staging
  Worker (workers.dev, dev Convex) or the production Worker (skillbundle.dev)
- `pnpm preview` — serve the last build locally
- `pnpm deploy:staging` / `pnpm deploy:production` — build and deploy by
  hand (`vite build`, then `cf deploy --prebuilt`). Production normally
  deploys from GitHub (Cloudflare Workers Builds); see docs/architecture.md §17
- `pnpm purge:staging` / `pnpm purge:production` — purge a Worker's whole
  cache (emergencies)
- `pnpm deploy:jobs:staging` / `pnpm deploy:jobs:production` — build and deploy
  the jobs Worker (`jobs/`). By hand only: pushes to GitHub don't deploy it
- `pnpm deploy:relay` — deploy `skills-token-relay/`, the one Vercel function
  that mints the skills.sh OIDC token for Convex (its README.md). Not part of
  the site; it deploys only by hand
- `pnpm lint` — ESLint
- `pnpm typecheck` — TypeScript
- `pnpm test` — Unit tests (vitest): `tests/**/*.test.ts` (Convex backend logic),
  then `pnpm test:jobs` (`jobs/tests/`, in workerd against a local D1)
- `pnpm e2e` / `pnpm e2e:ui` — Playwright (`e2e/**/*.spec.ts`) against the
  staging build: instant-navigation, landmark, share-metadata,
  floating-bar-clearance, no-accounts and skill-page guards, plus the admin
  gate in `e2e/authenticated/`
- `npx convex dev` — Start Convex dev server (runs alongside `pnpm dev`)
- `npx convex deploy` — Deploy Convex functions to production (manual;
  pushes to GitHub don't deploy Convex)

Both `pnpm dev` and `npx convex dev` must be running during local development.

**Each build reads its own env file.** `.env.development.local`,
`.env.staging.local` or `.env.production.local`, and the build stops with a
message if a public value the code uses is missing, if `.env.local` holds a
`VITE_` value, or if a production build has a dev key. docs/architecture.md
§17 and the notes at the top of `vite.config.mts`.

**Docs-, test- and tooling-only pushes do not deploy.** Workers Builds' build
watch paths (Cloudflare dashboard → the production Worker → Settings → Build)
skip a push when every changed file is `*.md`, or is under `tests/`, `e2e/`,
`plans/`, `reviews/`, `.github/`, `jobs/` or `skills-token-relay/` (the last two
deploy by hand). If the app ever reads a `.md` file or
imports from one of those folders, narrow those paths first, or the change
will never ship. `convex/` changes still build (but Convex itself deploys by
hand).

**Two test suites, deliberately non-overlapping.** `pnpm test` is vitest over
`tests/**/*.test.ts`; `pnpm e2e` is Playwright over `e2e/**/*.spec.ts`,
against the staging build served by `vite preview` on port 3100. Don't put
one kind of test in the other's directory — the globs are what keep the
runners apart. `pnpm check` is format:check + lint + typecheck + unit tests;
e2e is separate because it builds the app.

**Formatting is gated, so run `pnpm format` before committing.** Prettier owns
every file except `src/components/ui/cubby-ui/`, which is vendored through
`shadcn add` and excluded in `.prettierignore` — formatting it would be
reverted by the next component update and break the gate on arrival.
`src/components/charts/` used to be excluded for the same reason; it is now our own
code (see Charts below) and is formatted like everything else.

**`shadcn add @cubby-ui/style` needs a manual pass over `src/globals.css`
afterwards, every time.** `src/globals.css` is NOT in `.prettierignore`, so the
installer's four-space output fails `format:check` — run `pnpm format`. It also
runs an update-theme pass that echoes every non-color variable back into
`@theme inline` as `--x: var(--x)`. Those are inert (a self-reference is a cycle,
and the real values live in the unlayered `:root` / `.dark` further down, which
outrank the theme layer either way) but they accumulate; delete them. Delete ONLY
exact self-references — `--color-x: var(--x)` entries are real aliases that
generate utilities, and `--color-chrome: var(--chrome)` in particular is what
makes `bg-chrome` work.

`.gitattributes` pins the working tree to LF and is load-bearing for that gate,
not housekeeping. `core.autocrlf=true` is the Windows default and rewrites files
as CRLF whenever git materialises them; Prettier's default `endOfLine: "lf"`
then rejects them. Which files are hit depends on which ones git last checked
out, so without the pin `pnpm check` passes or fails according to your recent
branch switches. If `format:check` ever fails on a file that looks correct,
check its line endings first.

## Tech Stack

- **Framework:** TanStack Start (TanStack Router) with React 19, built with
  Vite 8 and deployed to Cloudflare Workers (Workers Cache in front) with
  Cloudflare's `cf` CLI. The Workers are configured in `cloudflare.config.ts`;
  there is no Wrangler and no `wrangler.jsonc` (moved Dec 2026, Wrangler
  commands mapped in docs/architecture.md §17)
- **Backend:** Cloudflare D1, R2, Vectorize and Workflows. Convex until it is
  deleted (see "Moving off Convex")
- **Auth:** none on the public site. Clerk signs in the admin on `/dev`, and
  only `src/components/dev-auth.tsx` may import it
- **Styling:** Tailwind CSS v4 with OKLch color system
- **Package manager:** pnpm
- **UI components:** Custom library in `src/components/ui/cubby-ui/` built on Radix UI and Base UI primitives. Component docs available at https://www.cubby-ui.dev/llms.txt
- **Icons:** HugeIcons (primary) and Lucide React
- **Animations:** Motion library (motion) for UI; charts animate through
  TanStack Charts' own motion renderer (see Charts below)
- **Charts:** TanStack Charts (`@tanstack/charts`)

## Architecture

This is a high-level map. The detailed, authoritative guides are:

- **[docs/architecture.md](docs/architecture.md)** — the app: whole-page
  caching in Workers Cache and the four cache policies, purging by tag, the
  route inventory, loading states (`pendingComponent`), the admin sign-in,
  the provider tree, data-fetching patterns,
  errors, e2e, env files and deploys. **Read this before any frontend /
  rendering / caching / auth work.** Rules from it that break silently:
  - **The server never reads a session.** A loader or server function that
    reads a cookie or token makes its page per-visitor, and it can no longer
    be cached for everyone.
  - **A route's cache headers are set twice,** by its `headers()` and by its
    server function's `setResponseHeaders`. Change both or neither.
  - **Restructuring a page means updating its `pendingComponent` in the same
    change** (§2). Nothing catches that drift: the e2e guards assert a
    skeleton commits instantly, not that it resembles the page, and a stale
    one reads to users as one skeleton replaced by a different one.
  - **Public values are `import.meta.env.VITE_*`, one env file per Vite
    mode** (`.env.development.local` / `.env.staging.local` /
    `.env.production.local`). Never put a `VITE_` value in `.env.local`:
    Vite reads it in every mode, so it would reach production. Secrets have
    no prefix and are Worker secrets (§17).
  - **Server-only files say so:** `import "@tanstack/react-start/server-only"`
    makes a production build fail if browser code imports the file. Needs
    Vite 8.4.2 or newer (TODO.md "Server-only protection").
  - **A section that's expensive on the client usually belongs on the server,
    not behind a deferral.** Deferring keeps the cost and adds a loading
    phase. Only genuinely per-interaction work (e.g. the shiki diff in
    `src/components/skill-history-row.tsx`) should stay lazy.
- **[docs/tanstack-start-migration.md](docs/tanstack-start-migration.md)** —
  the move from Next.js on Vercel to this app (Dec 2026): what was measured,
  the switch, and what was decided along the way. History, not a guide.
- **[docs/skill-lifecycle.md](docs/skill-lifecycle.md)** — backend skill pipeline: how skills enter the catalog, the sync / reconcile / curated / duplicate-detection jobs, "seen" + delisting rules, snapshots, and the `needs*` work-set patterns. **Read this before touching the sync or skill-lifecycle code.**
- **[docs/charts.md](docs/charts.md)** — the three charts and the TanStack Charts integration: how a definition is composed, what the hover overlay owns versus the library, the motion and density rules, and a long list of traps with the measurements behind them. **Read this before touching any chart.**

### Frontend → backend

Pages are rendered on the Worker and cached whole for everyone in Workers Cache;
route data comes from GET server functions (`src/server/`, through React Query),
and live data (install counts, search pickers) arrives in the browser over the
Convex websocket, or as cached requests on a D1 build (`src/lib/live-queries.ts`; admin
pages use `useQuery(convexQuery(...))` through TanStack Query or
`useQuery` from `convex/react`). There is no middleware and no public sign-in. `/dev`
lazy-loads Clerk and bridges it to Convex by JWT; the real boundary is
`assertAdmin` in Convex (docs/architecture.md §3).

### Convex backend (`convex/`) at a glance

Tables (`schema.ts`), grouped by concern:

- **Skills catalog:** `skills` (full ~10 KB rows), `skillSummaries` (slim ~1.3 KB denormalized rows that lists/search/cards read), `skillEmbeddings` (vector search), `skillAudits` + `skillSnapshots` (security verdicts + install-count history), `syncStats`.
- **Sync / dedup support:** `curatedOwnerSummaries`, `githubTreeCache`, `githubRepoResolution`, `repoFingerprintCache`, `wellKnownIndexes` (per-domain skills-index probe results; what decides whether a site page can show an install command).
- **Version archive:** `skillVersions` (one row per detected SKILL.md change, raw file in `_storage`; `isBaseline` marks a starting point rather than an edit).

Modules, grouped by concern:

- **Skill sync & lifecycle:** `skills.ts` (sync pipeline + catalog queries), `reconcile.ts`, `curated.ts` / `curatedRefresh.ts`, `duplicates.ts`, `audits.ts`, `crons.ts`, plus `lib/*` helpers (`detailRefresh`, `skillHealth`, `source`, `appDay`, `pagination`, `github`, `skillsApi`, `embeddings`, `aiFloor` — the 500-install floor for embedding and Jev tagging). Documented in docs/skill-lifecycle.md.
- **Leaderboards & discovery:** `leaderboards.ts` (trending/hot), `recommendations.ts` (repo matching on Convex: `analyzeRepoAnonymous`, called by the site's server function; the matching itself is `lib/repoMatch.ts` and `lib/repoRanking.ts`, which the site also runs on D1), `rateLimits.ts` (the per-visitor repo-match limits, with the numbers in `lib/matchLimits.ts`; read its header before changing a number or adding an app-wide limit), `tags.ts` (category tagging with TypeSafe's Jev model; the category list is `lib/categories.ts`, what each category means to the model is `lib/categoryDefinitions.ts`).
- **Well-known sources:** `wellKnown.ts` (weekly probe of each well-known domain's skills index, at the root and under a fixed set of base paths). Read its header before touching any `npx skills add` string — the command for a well-known source is not derivable from the source, and the obvious form is one the CLI resolves to a GitHub repo.
- **Blocklist:** `lib/blockedSources.ts` (sources refused as malicious or fake, checked
  at every way in) and `blockedSources.ts` (the hand-run purge). Steps to block a
  source are in the lib file's header.
- **New-source hold:** `lib/sourceHold.ts` (keeps never-seen sources that arrive
  already popular, or in a group of accounts created on one day, out of the
  catalog) and `heldSources.ts` (the account check and the /dev review).
- **Version archive & monitoring:** `skillVersions.ts` (read + write API over the change archive; `freshness.ts` decides which SKILL.mds to re-check).
- **Admin auth:** `auth.config.ts` (validates Clerk's JWT) and `assertAdmin` in `devStats.ts`. `convex.config.ts` registers the `@convex-dev/rate-limiter` component.
- **Admin / dev:** `devStats.ts` (the `/dev` dashboard stats), `devSeed.ts`,
  `githubOnly.ts` (admin add of skills that exist only on GitHub, not on
  skills.sh — see docs/skill-lifecycle.md "GitHub-only skills"),
  `githubOnlyAudit.ts` (read-only diagnostic: GitHub-only rows whose stored
  slug disagrees with their SKILL.md's frontmatter name), `bindAudit.ts`
  (read-only diagnostic: is the RIGHT SKILL.md bound to each skill — a
  different question from `githubOnlyAudit.ts`).

**Moving off Convex (in progress).** The public site and its scheduled work run on
Cloudflare: pages read D1 through `src/server/d1/`, and `jobs/` is a second Worker with
the scheduled jobs, deployed by hand. `convex/` still runs `/dev`, and is kept for a
short time as the way back, with its catalog jobs paused (`SYNC_PAUSED`). Staging builds
without `VITE_BACKEND=d1`, CI's included, still read the dev Convex. **Change a rule in
`jobs/src/` or `src/server/d1/`, not in `convex/`,** except for `convex/lib/`, which both
use. Read [plans/012-move-off-convex.md](plans/012-move-off-convex.md) first.

This list is "at a glance", not exhaustive — but every module and table it
NAMES should exist. It has twice pointed at files that had been deleted.

### Crons (`crons.ts`)

**Convex's, and paused in production** (`SYNC_PAUSED`). Production's schedules are in
`jobs/cloudflare.config.ts`.

Daily sync chain (`syncSkills` 06:00 UTC, a ~1h self-rescheduling walk → `reconcileUnseenSkills` chained off its end → Typesense sync; curated 06:30 and snapshot prune 06:45 run alongside, with the discovery/content/audit/embedding pipeline chained off the sync), hourly + 30-min leaderboard refreshes (trending / hot), daily cache cleanups, and a weekly Sunday chain (resolve repo identities 08:00 → curated refresh 09:00 → re-resolve stale identities 10:00 → well-known index probe 11:00). Production-only (gated by `CRONS_ENABLED`).

### Charts

Three charts, all built on **TanStack Charts** (`@tanstack/charts`): the sidebar
sparkline, the Stats tab's install-history chart, and the compare page's multi-line
chart. Shared pieces live in `src/components/charts/`; each chart file owns its own
`defineChart` definition, and `src/components/charts/charts.css` holds the styling
for nodes the library renders and we never author.

**[docs/charts.md](docs/charts.md) is the authoritative guide — read it before
touching any chart.** It is mostly a list of traps, each with the measurement
behind it, and the code is written short on the assumption you have read them.

One that costs the most time if you miss it: the library ships its own docs and
skills inside the package, at `node_modules/@tanstack/charts/docs/` and
`.../skills/`, indexed by `llms.txt`. Read those rather than relying on memory
or a docs mirror. They match the installed version, and this is a young library
that moves.

### Category and technology tagging

**Categories are implemented.** Every skill gets tags from a fixed list of 28
categories (Frontend, UI & Design, Testing & QA, …), assigned by TypeSafe's Jev model
in `convex/tags.ts` and documented in docs/skill-lifecycle.md "Category
tagging". They drive the home page's Category filter and the Categories block
in the skill page sidebar. They are deliberately **not** shown on catalog rows.

To change what a category means, edit `convex/lib/categoryDefinitions.ts`. Most
fixes are a sharper "doesNotCount" line, because the model reads literally.
Try the change on a sample on the dev Convex (`tags:markAllForTagging
'{"limit": 200}'`) before deploying the jobs Worker, bumping `CATEGORIES_VERSION` and re-tagging everything. Category keys are
stored on rows and in the search index; labels are display-only.

**Technology tags (Next.js, Supabase, …) are not implemented.**
`src/components/skill-card.tsx` still has an optional `technologies` prop that
nothing populates. The planned approach is in TODO.md: code finds technology
names in the SKILL.md, and Jev judges which ones the skill is actually about.

## Conventions

- **Path aliases:** `@/*` maps to `src/`, where all app code lives
  (`@/components/...`, `@/lib/...`, `@/hooks/...`). `@convex/*` maps to
  `convex/`, the one folder outside `src/` that app code imports from
  (`@convex/_generated/api`). Convex and `tests/` import from `src/lib` by
  relative path. This is the standard shadcn layout for a `src/` project, and
  the shadcn CLI depends on it. It installs registry items under `src/` in any
  project that has a `src/` folder, whatever `components.json` says, and it
  only maps a registry file's internal imports (`@/registry/default/...`)
  to where it installs them when `@/` points at that same folder. With
  `@/` mapped to the repo root, `shadcn add @cubby-ui/...` wrote imports
  like `@/components/button/button` that resolve to nothing. Keep any new
  alias off the `@/` prefix.
- **Class names:** Use `cn()` from `src/lib/utils.ts` (clsx + tailwind-merge)
- **Component variants:** Use `class-variance-authority` (cva)
- **UI components config:** See `components.json` for shadcn/ui style ("new-york"), icon library, and path aliases
- **Convex functions:** Use `v` validator from `convex/values` for all argument/return validation
- **One-shot repairs and backfills** (hand-run once via `npx convex run`, then
  dead) go in their own `convex/<name>Repair.ts`, with a DELETE-ON-COMPLETION
  header naming the commands and the exit condition, and a `TODO.md` entry that
  owns the deletion. Not inline in the module they repair. Reason, from Aug
  2026: a one-shot documented only in its own header was cloned into a
  near-duplicate the next day (`6e12f16` → `dcb61f5`) because nothing outside
  the file recorded that it existed. `skills.ts` still carries several that
  pre-date this rule (`backfillIsDelistedFalse`, `backfillLastSeenInApi`,
  `backfillNeedsRepoResolution`, `backfillArchiveBaselines`) — don't add
  another. Their presence is the argument for the rule, not an exception to it:
  none is called by anything, and what records that each is finished is
  scattered — a schema comment for two (`schema.ts`), a migration note for the
  same two (`docs/skill-lifecycle.md`), a `TODO.md` entry plus `freshness.ts`
  prose for `backfillArchiveBaselines`, and nothing at all outside its own file
  for `backfillNeedsRepoResolution`. No single place says which are retirable,
  which is exactly what the rule above fixes.

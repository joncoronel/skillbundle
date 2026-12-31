# AGENTS.md

This file is the primary guidance for AI coding agents (Claude Code, Codex, etc.)
working in this repository. It is the single source of truth — `CLAUDE.md` just
imports this file.

## Project Overview

Skillpeep (SkillBundle at skillbundle.dev until Dec 2026, and still with that name on the repo, the Workers and the databases) is a public directory of AI coding assistant skills. It syncs the skills.sh catalog and adds search, filters, comparison, GitHub repo matching, security audit results, and a change history for each skill. It is free and has no accounts (removed Dec 2026, plans/011-remove-accounts.md). See PRODUCT.md for the product context and positioning, and docs/architecture.md for the routes.

## Roadmap & ideas

Things we want to build, ideas, and parked decisions live in [TODO.md](TODO.md).
Check it for planned work and deferred decisions, and add to it rather than letting
ideas get lost in chat.

## Commands

- `pnpm dev` — Vite dev server in workerd, port 3200 (`.env.development.local`)
- `pnpm build:staging` / `pnpm build:production` — build the staging
  Worker (workers.dev, staging database) or the production Worker (skillpeep.dev)
- `pnpm preview` — serve the last build locally
- `pnpm deploy:staging` / `pnpm deploy:production` — build and deploy by
  hand (`vite build`, then `cf deploy --prebuilt`). Production normally
  deploys from GitHub (Cloudflare Workers Builds); see docs/architecture.md §17
- `pnpm purge:staging` / `pnpm purge:production` — purge a Worker's whole
  cache (emergencies)
- `pnpm deploy:jobs:staging` / `pnpm deploy:jobs:production` — build and deploy
  the jobs Worker (`jobs/`). By hand only: pushes to GitHub don't deploy it
- `pnpm deploy:relay` — deploy `skills-token-relay/`, the one Vercel function
  that mints the skills.sh OIDC token for the jobs (its README.md). Not part of
  the site; it deploys only by hand
- `pnpm lint` — ESLint
- `pnpm typecheck` — TypeScript
- `pnpm test` — Unit tests (vitest): `tests/**/*.test.ts` (pure functions and
  the site's handlers), then `pnpm test:jobs` (`jobs/tests/`, in workerd against a local D1)
- `pnpm e2e` / `pnpm e2e:ui` — Playwright (`e2e/**/*.spec.ts`) against the
  staging build on a local, made-up catalog (`e2e/seed.mjs`): instant-navigation, landmark, search, search-filters, share-metadata,
  floating-bar-clearance, no-accounts (with the admin gate), add-skill and skill-page guards

`pnpm dev` reads the deployed **staging** database, which needs `cf auth login`.
`pnpm dev:local` uses a local one with a made-up catalog instead (`e2e/seed.mjs`).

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
will never ship. A change in `shared/` deploys the site by itself, but the jobs
Worker uses it too and still has to be deployed by hand.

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
- **Backend:** Cloudflare D1 (database), R2 (raw SKILL.md files), Vectorize (repo
  matching) and Workflows (the scheduled jobs)
- **Auth:** none on the public site. Cloudflare Access guards `/dev`, and every admin
  action checks its token in `src/server/admin/api.ts` (docs/architecture.md §3)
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
    phase. Only genuinely per-interaction work (e.g. the diff in
    `src/components/file-history.tsx`) should stay lazy.
- **[docs/tanstack-start-migration.md](docs/tanstack-start-migration.md)** —
  the move from Next.js on Vercel to this app (Dec 2026): what was measured,
  the switch, and what was decided along the way. History, not a guide.
- **[docs/skill-lifecycle.md](docs/skill-lifecycle.md)** — backend skill pipeline: how skills enter the catalog, the sync / reconcile / curated / duplicate-detection jobs, "seen" + delisting rules, snapshots, and the `needs*` work-set patterns. **Read this before touching the sync or skill-lifecycle code.**
- **[docs/charts.md](docs/charts.md)** — the three charts and the TanStack Charts integration: how a definition is composed, what the hover overlay owns versus the library, the motion and density rules, and a long list of traps with the measurements behind them. **Read this before touching any chart.**

### Frontend → backend

Pages are rendered on the Worker and cached whole for everyone in Workers Cache;
route data comes from GET server functions (`src/server/`, through React Query), which
read D1 (`src/server/d1/`). What a page loads later (install counts, the leaderboards)
is a cached request to `src/server/live.ts` (`src/lib/live-queries.ts`), and search goes
straight from the browser to Typesense. There is no middleware and no public sign-in.
The admin page calls `/dev/api/` (docs/architecture.md §3).

### The jobs Worker (`jobs/`)

Everything scheduled, in a second Worker that shares the site's database. **It deploys by
hand** (`pnpm deploy:jobs:production`), never while a daily sync is running. Its
Workflows, in `jobs/cloudflare.config.ts`:

- **`DailySync`** (06:00 UTC, one to three hours; also "Run sync now" on `/dev`): the
  skills.sh leaderboard, new-source checks, SKILL.md files and their history, install
  counts of skills off the leaderboard, delisting, audits, vectors, categories, repo
  renames and copies, well-known sites, the search index. `jobs/src/daily-sync.ts` is the
  order; each part is its own file, and one giving up doesn't stop the rest.
- **`HourlyLists`** (hourly): Trending and Hot, and deleting old repo-match data, which the
  privacy page promises.
- **`ClearPages`** (every 10 minutes): clears changed skill pages from the site's cache.
- **`AddRequested`** (started by the site): lists skills people added on `/add`, once their repo is
  approved on `/dev` (docs/skill-lifecycle.md "Added by hand").
- **`RebuildSearch`** (by hand): empties and refills the search index, for a change to its
  fields.

Only production has schedules and may touch search and cached pages (`LIVE_EFFECTS`).
Staging's jobs run when started by hand. The tables are `jobs/migrations/`: add a new
file, and apply it to a database before deploying code that needs it.

### Shared rules (`shared/`)

What the site and the jobs Worker both use, or could: clients for skills.sh, GitHub,
Voyage, Celeris and Typesense, and the rules for matching files, sources and categories.
A change here needs both deploys. Read these headers before changing what they cover:

- `blockedSources.ts`: sources refused as malicious or fake, and the steps to block one.
- `sourceHold.ts`: keeps never-seen sources that arrive already popular, or in a group of
  accounts created on one day, out of the catalog until reviewed on `/dev`.
- `matchLimits.ts`: the per-visitor limits of repo matching and `/add`, and why there is no app-wide one.
- `wellKnownProbe.ts`: read before touching any `npx skills add` string. The command for a
  well-known source is not derivable from the source, and the obvious form is one the CLI
  resolves to a GitHub repo.
- `aiFloor.ts`: the install floors for vectors and categories (100) and repo matching (500).
- `relayToken.ts`: how the jobs sign in to skills.sh.

### Charts

Three charts, all built on **TanStack Charts** (`@tanstack/charts`), in
`src/components/charts/`: a skill's installs, the compare page's lines, and Quick look's
small one. None has a tooltip: pointing at a day changes the numbers above the chart.

**[docs/charts.md](docs/charts.md) is the authoritative guide — read it before
touching any chart.** The code is written short on the
assumption you have read its traps.

One that costs the most time if you miss it: the library ships its own docs and
skills inside the package, at `node_modules/@tanstack/charts/docs/` and
`.../skills/`, indexed by `llms.txt`. Read those rather than relying on memory
or a docs mirror. They match the installed version, and this is a young library
that moves.

### Category and technology tagging

**Categories are implemented.** Every skill gets tags from a fixed list of 28
categories (Frontend, UI & Design, Testing & QA, …), assigned by Celeris's decision model
in `jobs/src/tag-skills.ts` and documented in docs/skill-lifecycle.md "Category
tagging". They drive the Category filter and the category pages. A row shows the main one, and the
skill's page shows them all.

To change what a category means, edit `shared/categoryDefinitions.ts`. Most
fixes are a sharper "doesNotCount" line, because the model reads literally.
Then bump `CATEGORIES_VERSION` and deploy the
jobs Worker. Old rows keep their tags until their file changes: to redo them, set
`needs_tagging = 1` on them in D1, a sample first. Category keys are
stored on rows and in the search index; labels are display-only.

**Technology tags (Next.js, Supabase, …) are not implemented.** The planned approach is in TODO.md: code finds technology
names in the SKILL.md, and the categories model judges which ones the skill is actually about.

## Conventions

- **Path aliases:** `@/*` maps to `src/`, where all app code lives
  (`@/components/...`, `@/lib/...`, `@/hooks/...`). `@shared/*` maps to
  `shared/`, the one folder outside `src/` that app code imports from. `jobs/`,
  `shared/` and `tests/` import by relative path. This is the standard shadcn layout for a `src/` project, and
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
- **One-shot repairs and backfills** go in their own file with a DELETE-ON-COMPLETION
  header naming the command and the exit condition, and a `TODO.md` entry that owns the
  deletion. Not inline in the module they repair: in Aug 2026 a one-shot documented only
  in its own header was cloned into a near-duplicate the next day, because nothing else
  recorded that it existed.

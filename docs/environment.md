# Environment variables

The full reference for every variable the app reads. For getting a dev
environment running, start with [CONTRIBUTING.md](../CONTRIBUTING.md). The
reasoning behind the layout is in the notes at the top of `vite.config.mts`
and in docs/architecture.md §17.

Values live in four places:

| Where                  | What                                    | Set with                                             |
| ---------------------- | --------------------------------------- | ---------------------------------------------------- |
| One env file per mode  | Public `VITE_*` values, built into code | editing the file                                     |
| `.env.local`           | Local secrets only                      | editing the file                                     |
| Each Worker            | Server secrets                          | `cf workers secrets update <NAME> --worker <worker>` |
| Each Convex deployment | Backend values                          | `npx convex env set <NAME> <value>`                  |

`.env.example` is a template for the files.

## Public values (`VITE_*`)

Read in code as `import.meta.env.VITE_*` (typed in `src/vite-env.d.ts`).
Vite writes them into the code at build time, so anyone can read them: never
put a secret in one.

Each Vite mode is one Worker and has its own gitignored file:

| File                     | Used by                                       | Worker                                     |
| ------------------------ | --------------------------------------------- | ------------------------------------------ |
| `.env.development.local` | `pnpm dev`                                    | none (local dev server, port 3200)         |
| `.env.staging.local`     | `pnpm build:staging`, `deploy:staging`, `e2e` | `skillbundle` (workers.dev, dev Convex)    |
| `.env.production.local`  | `pnpm build:production`, `deploy:production`  | `skillbundle-production` (skillbundle.dev) |

Each file takes:

- `VITE_SITE_URL`: the site's own https origin, used for canonical URLs,
  `og:image`, robots.txt and the sitemaps. Not needed for dev: the dev server
  uses its own address.
- `VITE_CONVEX_URL`: that mode's Convex deployment (dev Convex for dev and
  staging, production Convex for production).
- `VITE_BACKEND`: which database the pages read, `convex` or `d1`, Cloudflare's. Unset
  means `d1` in production and `convex` elsewhere (plans/012-move-off-convex.md). With `d1`, a build for staging or the
  dev server reads the deployed staging database, so it needs `cf auth login`.
- `VITE_CLERK_PUBLISHABLE_KEY`: the admin sign-in on `/dev`. A production build
  refuses a dev key (it must be `pk_live_`).
- `VITE_TYPESENSE_HOST`, `VITE_TYPESENSE_SEARCH_KEY`,
  `VITE_TYPESENSE_COLLECTION`: search is browser-direct to Typesense.
  Optional outside production, where search reports itself unconfigured
  without them; required in production. Use the `skills_dev` collection
  outside production and `skills` in production.
- `VITE_OPENPANEL_CLIENT_ID`: analytics. Leave it empty outside production
  (analytics is off there); required in production.
- `VITE_TURNSTILE_SITE_KEY`: the repo-match bot check. Cloudflare's
  always-pass test key (`1x00000000000000000000AA`) for dev; the real site
  key for staging and production. A production build refuses the test key.

The staging and production files also hold two values for the deploy and
purge scripts. They have no `VITE_` prefix, so Vite ignores them:

- `WORKER_URL`: the Worker's address, for `scripts/keep-previous-assets.mjs`
  and `scripts/purge-workers-cache.mjs`.
- `REVALIDATE_SECRET`: the same value as that Worker's secret, for the purge
  script.

Rules the build enforces (`checkBuildEnv` and the required-value check in
`vite.config.mts`):

- **A build fails if any `VITE_` value the code reads is unset,** except the
  ones in `OPTIONAL_OUTSIDE_PRODUCTION` on a non-production build. The names
  come from the source, so there is no list to keep current.
- **`.env` and `.env.local` may hold no `VITE_` value.**
  Vite reads them in every mode, so a dev value there would reach production
  wherever the production file lacks that key.
- **The mode picks the Worker.** `cloudflare.config.ts` returns
  `skillbundle-production` for `--mode production` and the staging Worker
  for any other mode. No variable is involved: the committed
  `.env.production` that set `CLOUDFLARE_ENV=production` for Wrangler is
  gone, because Vite plugin v2 and cf ignore `CLOUDFLARE_ENV`.

**Keep a `CONVEX_URL=` line in `.env.local`.** `npx convex dev` saves the dev
deployment's URL into `.env.local`. If the file already has a line under one
of the names it knows (`CONVEX_URL`, `NEXT_PUBLIC_CONVEX_URL`,
`VITE_CONVEX_URL`, ...), it updates that line and keeps its name; if it has
none, it adds one named for the framework it detects, which for this Vite
app is `VITE_CONVEX_URL`, and every build then stops (a `VITE_` value in
`.env.local`). Checked against the Convex CLI's `loadEnvFileUrlConfig` (Dec
2026). Plain `CONVEX_URL` is read by nothing in the app (Vite ignores names
without the prefix); it is only there for the CLI to update. The app's own
dev URL is `VITE_CONVEX_URL` in `.env.development.local` and
`.env.staging.local`.

**Keep a `CONVEX_SITE_URL=` line too, for the same reason.** Convex 1.45 also
saves the deployment's HTTP actions URL, and with no line to update it added
`VITE_CONVEX_SITE_URL` (Dec 10 2026). Renamed to `CONVEX_SITE_URL`, the CLI
kept that name on its next start. Nothing in the app reads it either.

## Local secrets (`.env.local`)

No public values. Only secrets that local tools read:

- `CLERK_SECRET_KEY`: Clerk's development secret key (`sk_test_`). The e2e
  suite uses it to create and sign in its test user; without an `sk_test_`
  key the signed-in tests don't run. `playwright.config.ts` reads
  `.env.local` and `.env.staging.local` itself.
- `TURNSTILE_SECRET_KEY`: Cloudflare's always-pass test secret
  (`1x0000000000000000000000000000000AA`), the dev server's stand-in for the
  Worker secret.
- `WORKER_URL`, `REVALIDATE_SECRET`: the staging scripts also read them from
  here (`pnpm deploy:staging`, `pnpm purge:staging`).

## Worker secrets

Server secrets have no prefix. They are read on the server with
`process.env`, and set on each Worker (`skillbundle` and
`skillbundle-production`) with
`cf workers secrets update <NAME> --worker <worker>` or in the dashboard. In
a terminal cf asks for the type (`secret_text`) and the value, masked; in a
script, pipe the value in with `--type secret_text`. Don't pass it with
`--text`, which leaves it in shell history. Setting one makes a new Worker
version, which starts with an empty cache. Deploys keep the secrets already
on the Worker (cf uploads with `keepSecrets`), so none is declared in
`cloudflare.config.ts`.

- `REVALIDATE_SECRET`: checked by `/api/revalidate`. Must match the
  `REVALIDATE_SECRET` of what calls it: production's jobs Worker
  (`skillbundle-jobs-production`), and the Convex deployment.
- `REPO_MATCH_SECRET`: what visitors' IPs are hashed with for repo matching's limits.
  On a Convex build it is also sent to Convex, and must match Convex's.
- `VOYAGE_API_KEY`: turns a repo into a vector for repo matching. Only a D1 build
  needs it; otherwise Convex's own copy does this.
- `TURNSTILE_SECRET_KEY`: Turnstile siteverify for repo matching.
- `GITHUB_TOKEN`: the star count on skill pages, and repo matching on a D1 build. It lifts GitHub's limit
  from 60 requests an hour to 5000; a failed fetch caches the page for an
  hour instead of a week.

## Deploying from GitHub (Workers Builds)

The production Worker builds and deploys on Cloudflare when the production
branch changes. Those builds can't see local files, so every `VITE_` value in
`.env.production.local`, plus `WORKER_URL`, is set as a **build variable**
(Worker > Settings > Build > Build variables and secrets). A missing value
fails the build and names itself. The deploy command is
`npx cf deploy --prebuilt --mode production` (docs/architecture.md §17). The Worker secrets above stay where they are; the build
doesn't need them. Details: "Deploying from GitHub" in
docs/tanstack-start-migration.md.

## Convex (`npx convex env set …`)

Set on each Convex deployment; add `--prod` for production.

- `CLERK_JWT_ISSUER_DOMAIN`: validates the admin's Clerk token on `/dev`.
- `SKILLS_SH_API_KEY`, `VOYAGE_API_KEY`
- `TYPESAFE_API_KEY`: category tagging with TypeSafe's Jev model
  (`convex/tags.ts`). Optional: without it the tagging step logs and skips, and
  flagged skills wait until a key is set.
- `GITHUB_TOKEN` (optional), `ADMIN_EMAILS`
- `TYPESENSE_HOST`, `TYPESENSE_ADMIN_API_KEY`, `TYPESENSE_COLLECTION` (required outside production, see `docs/search-overhaul.md`)
- `REPO_MATCH_SECRET`: must match the Worker's (see above).
- `REVALIDATE_SECRET`, `SITE_REVALIDATE_URL`: where Convex sends cache
  purges. Dev Convex points at the staging Worker
  (`https://skillbundle.joncorone.workers.dev/api/revalidate`), production
  Convex at `https://skillbundle.dev/api/revalidate`. The secret must match
  that Worker's. **The URL must be the canonical host** (the apex, since
  `www` redirects to it). Convex sends the secret in a custom header and
  refuses to follow redirects, since a hop would forward the secret to
  wherever it points, so a non-canonical URL fails every call rather than
  silently working.
- `SKILLS_TOKEN_URL`, `SKILLS_TOKEN_SECRET` (in Convex, production only): the Vercel
  OIDC relay, `https://skillbundle-jon-dev.vercel.app/api/skills-token`
  (`skills-token-relay/`), and the secret it checks, which must match
  `SKILLS_TOKEN_SECRET` on that Vercel project. If the relay fails, calls fall
  back to `SKILLS_SH_API_KEY`, so keep that set too. See
  `convex/lib/skillsAuth.ts`. The jobs Worker (`jobs/`) uses the same relay: its
  URL is in `jobs/cloudflare.config.ts`, and `SKILLS_TOKEN_SECRET` is a secret there.
- `CRONS_ENABLED`: set to `true` on production only. Cron jobs (skill sync,
  leaderboards) are skipped unless this is `true`, so dev deployments don't run
  the sync. Populate a dev deployment on demand with
  `npx convex run skills:syncSkills`.
- `SYNC_PAUSED`: `true` stops the sync and leaderboard jobs in production, for the move
  to Cloudflare. Page clearing and the privacy cleanups keep running. Both settings are
  read when Convex is deployed, so deploy after changing one.

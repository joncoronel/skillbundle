# Environment variables

The full reference for every variable the app reads. For getting a dev
environment running, start with [CONTRIBUTING.md](../CONTRIBUTING.md). The
reasoning behind the layout is in the notes at the top of `vite.config.mts`
and in docs/architecture.md §17.

Values live in three places:

| Where                 | What                                    | Set with                                             |
| --------------------- | --------------------------------------- | ---------------------------------------------------- |
| One env file per mode | Public `VITE_*` values, built into code | editing the file                                     |
| `.env.local`          | Local secrets only                      | editing the file                                     |
| Each Worker           | Server secrets                          | `cf workers secrets update <NAME> --worker <worker>` |

`.env.example` is a template for the files.

## Public values (`VITE_*`)

Read in code as `import.meta.env.VITE_*` (typed in `src/vite-env.d.ts`).
Vite writes them into the code at build time, so anyone can read them: never
put a secret in one.

Each Vite mode is one Worker and has its own gitignored file:

| File                     | Used by                                       | Worker                                   |
| ------------------------ | --------------------------------------------- | ---------------------------------------- |
| `.env.development.local` | `pnpm dev`                                    | none (local dev server, port 3200)       |
| `.env.staging.local`     | `pnpm build:staging`, `deploy:staging`, `e2e` | `skillbundle` (workers.dev)              |
| `.env.production.local`  | `pnpm build:production`, `deploy:production`  | `skillbundle-production` (skillpeep.dev) |

Each file takes:

- `VITE_SITE_URL`: the site's own https origin, used for canonical URLs,
  `og:image`, robots.txt and the sitemaps. Not needed for dev: the dev server
  uses its own address.
- `VITE_TYPESENSE_HOST`, `VITE_TYPESENSE_SEARCH_KEY`,
  `VITE_TYPESENSE_COLLECTION`: search is browser-direct to Typesense.
  Optional outside production, where search reports itself unconfigured
  without them; required in production. Use the `skills`
  collection. `skills_dev` still exists, but nothing updates it.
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

The database isn't one of these: `cloudflare.config.ts` connects each Worker to its own.
`pnpm dev`, `pnpm preview` and `pnpm build:staging` use the staging one, which needs
`cf auth login`. `pnpm dev:local` uses a local one instead (`LOCAL_CATALOG=1`),
filled by `e2e/seed.mjs`.

## Local secrets (`.env.local`)

No public values. Only secrets that local tools read:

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
  `REVALIDATE_SECRET` of the jobs Worker that calls it.
- `REPO_MATCH_SECRET`: what visitors' IPs are hashed with for repo matching's limits.
- `VOYAGE_API_KEY`: turns a repo into a vector for repo matching.
- `TURNSTILE_SECRET_KEY`: Turnstile siteverify for repo matching.
- `GITHUB_TOKEN`: the star count on skill pages, and repo matching. It lifts GitHub's limit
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

## The jobs Worker

`skillbundle-jobs-production`, and `skillbundle-jobs` for staging. Its plain values are in
`jobs/cloudflare.config.ts`. These are its secrets, set the same way as above:

- `SKILLS_TOKEN_SECRET`: what the Vercel relay checks (`skills-token-relay/`). It must
  match `SKILLS_TOKEN_SECRET` on that Vercel project. Why there is a relay is in
  `shared/relayToken.ts`.
- `SKILLS_SH_API_KEY`: used when the relay fails, so keep it set.
- `GITHUB_TOKEN`: finding and checking SKILL.md files.
- `VOYAGE_API_KEY`: the vectors for repo matching and similar skills.
- `CELERIS_API_KEY`: category tagging with Celeris's decision model. While it gets no
  answers, skills wait and the daily sync reports "categories" as failed.
- `TYPESENSE_HOST`, `TYPESENSE_ADMIN_API_KEY`: the search index. The admin key can delete
  everything, so it is never on the site's Worker.
- `SITE_REVALIDATE_URL`, `REVALIDATE_SECRET`: where it sends cache purges,
  `https://skillpeep.dev/api/revalidate`, and that Worker's secret. **The URL must be the
  canonical host** (the apex, since `www` redirects to it): the secret goes in a header,
  and redirects are refused so it can't follow one.

The last four are placeholders on staging, where `LIVE_EFFECTS` is off.

import { bindings, defineConfig, type WorkerConfig } from "cf/config";

// The two Workers, built from the same code. Converted from wrangler.jsonc by
// `cf migrate` (Dec 2026); how they're built and deployed is
// docs/architecture.md §17.
//
// The Vite mode picks the Worker, and nothing else does: `vite build --mode
// production` (or `cf deploy --mode production`) is skillbundle-production,
// every other mode is the staging Worker, `vite dev` included. The Vite plugin
// passes its mode in as `ctx.mode`. (With Wrangler it was CLOUDFLARE_ENV, set
// by a committed .env.production; Vite plugin v2 no longer reads it.)
//
// `cf migrate` flags `production` as clashing with Vite's default build mode.
// Here that's the point: the mode names match the env files
// (.env.production.local is the production Worker's values), and
// vite.config.mts refuses a build without an explicit --mode, so no build
// lands on production by default. The selection itself is at the bottom.

// The catalog database, the raw SKILL.md files and the skills' vectors, which the jobs
// Worker fills (jobs/cloudflare.config.ts). `pnpm dev` and `pnpm preview` use the
// deployed ones (`remote`, which needs the id), because a local copy would be empty.
//
// LOCAL_CATALOG=1 is for the e2e suite: a local database and file store, filled by
// e2e/seed.mjs. Vectorize and another Worker's Workflow have no local version, so repo
// matching and "Run sync now" don't work there.
const isLocal = process.env.LOCAL_CATALOG === "1";
const catalog = (name: string, id: string, suffix = "") => ({
  DB: bindings.d1({ name, id, dev: { remote: !isLocal } }),
  FILES: bindings.r2({ name, dev: { remote: !isLocal } }),
  ...(!isLocal && {
    VECTORS: bindings.vectorize({ name, dev: { remote: true } }),
    // "Run sync now" on /dev starts the jobs Worker's daily run.
    DAILY_SYNC: bindings.workflow({
      name: `daily-sync${suffix}`,
      worker: `skillbundle-jobs${suffix}`,
      exportName: "DailySync",
    }),
    // Lists the skills people added, once their repo is approved.
    ADD_REQUESTED: bindings.workflow({
      name: `add-requested${suffix}`,
      worker: `skillbundle-jobs${suffix}`,
      exportName: "AddRequested",
    }),
  }),
});

// What both Workers share. One object, so the two can't drift.
const shared = {
  compatibilityDate: "2026-12-01",
  compatibilityFlags: ["nodejs_compat"],
  // TanStack Start's handler plus an X-Worker-Version header.
  entrypoint: "src/server.ts",
  // Workers Cache: a tiered cache in front of the Worker, driven by the
  // response's Cache-Control / CDN-Cache-Control headers and purged by
  // Cache-Tag (src/routes/api/revalidate.ts).
  //
  // No `crossVersionCache` (it defaults to false), deliberately: with it,
  // entries would survive a deploy, and cached HTML would reference the
  // previous build's hashed JS, which the new build no longer serves. Without
  // it each deploy starts the cache empty (measured Dec 8 2026). A miss costs
  // only CPU, not a write fee.
  cache: { enabled: true },
  observability: { enabled: true },
  env: {
    // The deployed version's ID, for the X-Worker-Version header
    // (src/server.ts).
    CF_VERSION_METADATA: bindings.versionMetadata(),
  },
} satisfies Partial<WorkerConfig>;

// Staging: the workers.dev Worker (`pnpm deploy:staging`, values in
// .env.staging.local). No Access application guards it, so its /dev is closed. With no
// `domains`, workers.dev is on by default, as are its version URLs.
const staging = {
  ...shared,
  name: "skillbundle",
  env: {
    ...shared.env,
    ...catalog("skillbundle-staging", "ee5bb5fc-b6f3-4a14-9205-b6743aede3a5"),
  },
} satisfies WorkerConfig;

// Production: a separate Worker, `skillbundle-production`
// (`pnpm deploy:production`, values in .env.production.local). Its own
// secrets, its own cache. It serves skillpeep.dev. It also answers on
// preview.skillbundle.dev, which got the cutover rehearsal, and on skillbundle.dev, the
// old address. All of them share one cache (src/server.ts). A Cloudflare
// redirect rule sends skillbundle.dev to skillpeep.dev before the Worker runs. The two
// www addresses are redirect rules too, as Cloudflare's custom-domain docs recommend.
const production = {
  ...shared,
  name: "skillbundle-production",
  env: {
    ...shared.env,
    ...catalog(
      "skillbundle-production",
      "831d114d-9b73-4a5e-8483-832c564ee7f0",
      "-production",
    ),
    // The Cloudflare Access application that guards skillpeep.dev/dev
    // (src/server/admin/access.ts). Not secrets. Without them nobody is an admin.
    ACCESS_TEAM: bindings.text("https://small-cell-4ca3.cloudflareaccess.com"),
    ACCESS_AUDIENCE: bindings.text(
      "738381ee3dcc0543beb130fa01611f14fc37807fcabc6f305c711cc180255707",
    ),
  },
  workersDev: false,
  // Plain strings serve production traffic only, like Wrangler's
  // `custom_domain: true` routes did.
  domains: ["skillpeep.dev", "skillbundle.dev", "preview.skillbundle.dev"],
} satisfies WorkerConfig;

export default defineConfig((ctx) => ({
  worker: ctx.mode === "production" ? production : staging,
}));

import { bindings, defineConfig, exports } from "cf/config";

// The jobs Worker. Separate from the site's (../cloudflare.config.ts) so pages
// don't load the sync code and a failing job can't take the site down. Both use
// the same database.
//
// Staging has no schedules, so it runs only what is started by hand.
export default defineConfig((ctx) => {
  const production = ctx.mode === "production";
  /** UTC. */
  const every = (cron: string) => production && { schedules: [cron] };
  return {
    worker: {
      name: production ? "skillbundle-jobs-production" : "skillbundle-jobs",
      entrypoint: "src/index.ts",
      compatibilityDate: "2026-12-01",
      compatibilityFlags: ["nodejs_compat"],
      workersDev: false,
      observability: { enabled: true },
      // Subrequests are counted over a whole Workflow run, and the default 10,000 is too
      // few: the daily sync can ask about 25,000 skills one by one, and as many audits.
      // The docs give the CPU time per step in one place and per invocation in another.
      // At the default 30 seconds a light step ran out late in the first full sync, so
      // steps seem to share it. This is the most there is.
      limits: { subrequests: 1_000_000, cpuMs: 300_000 },
      env: {
        DB: bindings.d1({
          name: production ? "skillbundle-production" : "skillbundle-staging",
        }),
        FILES: bindings.r2({
          name: production ? "skillbundle-production" : "skillbundle-staging",
        }),
        VECTORS: bindings.vectorize({
          name: production ? "skillbundle-production" : "skillbundle-staging",
        }),
        SKILLS_TOKEN_URL: bindings.text(
          "https://skillbundle-jon-dev.vercel.app/api/skills-token",
        ),
        SKILLS_TOKEN_SECRET: bindings.secret(),
        SKILLS_SH_API_KEY: bindings.secret(),
        GITHUB_TOKEN: bindings.secret(),
        VOYAGE_API_KEY: bindings.secret(),
        TYPESAFE_API_KEY: bindings.secret(),
        // Whether it may change the search index and the site's cached pages.
        // Staging's secrets for them are placeholders.
        LIVE_EFFECTS: bindings.text(production ? "on" : "off"),
        TYPESENSE_HOST: bindings.secret(),
        TYPESENSE_ADMIN_API_KEY: bindings.secret(),
        TYPESENSE_COLLECTION: bindings.text(
          production ? "skills" : "skills_staging",
        ),
        SITE_REVALIDATE_URL: bindings.secret(),
        REVALIDATE_SECRET: bindings.secret(),
      },
      exports: {
        DailySync: exports.workflow({
          name: production ? "daily-sync-production" : "daily-sync",
          // The most there is. A normal day takes 2,500, but one with a lot to catch
          // up on can pass the default 10,000, which would end the run partway.
          limits: { steps: 25_000 },
          ...every("0 6 * * *"),
        }),
        ClearPages: exports.workflow({
          name: production ? "clear-pages-production" : "clear-pages",
          ...every("*/10 * * * *"),
        }),
        HourlyLists: exports.workflow({
          name: production ? "hourly-lists-production" : "hourly-lists",
          ...every("15 * * * *"),
        }),
        // Started by the site, when a skill is added on /add.
        AddRequested: exports.workflow({
          name: production ? "add-requested-production" : "add-requested",
        }),
        // By hand only (src/rebuild-search.ts).
        RebuildSearch: exports.workflow({
          name: production ? "rebuild-search-production" : "rebuild-search",
        }),
      },
    },
  };
});

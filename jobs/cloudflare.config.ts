import { bindings, defineConfig, exports } from "cf/config";

// The jobs Worker. Separate from the site's (../cloudflare.config.ts) so pages
// don't load the sync code and a failing job can't take the site down. Both use
// the same database.
//
// Not deployed yet, and it has no schedules: plans/012-move-off-convex.md.
export default defineConfig((ctx) => {
  const production = ctx.mode === "production";
  return {
    worker: {
      name: production ? "skillbundle-jobs-production" : "skillbundle-jobs",
      entrypoint: "src/index.ts",
      compatibilityDate: "2026-12-01",
      compatibilityFlags: ["nodejs_compat"],
      workersDev: false,
      observability: { enabled: true },
      // Counted over a whole Workflow run, and the default 10,000 is too few: the
      // import copies well over 100,000 files, two requests each.
      limits: { subrequests: 1_000_000 },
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
        SKILLS_SH_API_KEY: bindings.secret(),
        GITHUB_TOKEN: bindings.secret(),
        VOYAGE_API_KEY: bindings.secret(),
        TYPESAFE_API_KEY: bindings.secret(),
      },
      exports: {
        DailySync: exports.workflow({
          name: production ? "daily-sync-production" : "daily-sync",
        }),
        HourlyLists: exports.workflow({
          name: production ? "hourly-lists-production" : "hourly-lists",
        }),
        ImportData: exports.workflow({
          name: production ? "import-data-production" : "import-data",
        }),
        ImportFiles: exports.workflow({
          name: production ? "import-files-production" : "import-files",
        }),
      },
    },
  };
});

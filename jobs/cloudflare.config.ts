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
      },
      exports: {
        DailySync: exports.workflow({
          name: production ? "daily-sync-production" : "daily-sync",
        }),
        ImportData: exports.workflow({
          name: production ? "import-data-production" : "import-data",
        }),
      },
    },
  };
});

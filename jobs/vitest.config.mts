import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

const path = (p: string) => resolve(import.meta.dirname, p);

// Runs in workerd against a real local D1, so SQL is tested as D1 runs it.
// Bindings are written out here rather than read from cloudflare.config.ts, so
// no local secret is needed.
export default defineConfig({
  // `@/` and `@shared/`, for the site's reads (tests/site-reads.test.ts).
  resolve: { tsconfigPaths: true },
  plugins: [
    cloudflareTest(async () => ({
      main: path("./tests/worker.ts"),
      miniflare: {
        compatibilityDate: "2026-12-01",
        compatibilityFlags: ["nodejs_compat"],
        d1Databases: ["DB"],
        r2Buckets: ["FILES"],
        serviceBindings: {
          VECTORS: {
            // miniflare's name for "this Worker". It isn't a direct dependency.
            name: Symbol.for("miniflare.kCurrentWorker"),
            entrypoint: "FakeVectors",
          },
        },
        workflows: {
          DAILY_SYNC: { name: "daily-sync", className: "DailySync" },
          CLEAR_PAGES: { name: "clear-pages", className: "ClearPages" },
          HOURLY_LISTS: { name: "hourly-lists", className: "HourlyLists" },
          ADD_REQUESTED: { name: "add-requested", className: "AddRequested" },
          REBUILD_SEARCH: {
            name: "rebuild-search",
            className: "RebuildSearch",
          },
        },
        bindings: {
          SKILLS_SH_API_KEY: "test-key",
          GITHUB_TOKEN: "test-token",
          VOYAGE_API_KEY: "test-voyage",
          CELERIS_API_KEY: "test-celeris",
          LIVE_EFFECTS: "off",
          TYPESENSE_HOST: "search.test",
          TYPESENSE_ADMIN_API_KEY: "test-search",
          TYPESENSE_COLLECTION: "skills_test",
          SITE_REVALIDATE_URL: "https://site.test/api/revalidate",
          REVALIDATE_SECRET: "test-secret",
          MIGRATIONS: await readD1Migrations(path("./migrations")),
        },
      },
    })),
  ],
  test: {
    root: path("."),
    include: ["tests/**/*.test.ts"],
    setupFiles: ["./tests/setup.ts"],
  },
});

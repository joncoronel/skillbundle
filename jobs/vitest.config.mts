import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Runs in workerd against a real local D1, so SQL is tested as D1 runs it.
// Bindings are written out here rather than read from cloudflare.config.ts, so
// no local secret is needed.
export default defineConfig({
  // `@/` and `@convex/`, for the site's reads (tests/site-reads.test.ts).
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
          IMPORT_DATA: { name: "import-data", className: "ImportData" },
          IMPORT_FILES: { name: "import-files", className: "ImportFiles" },
        },
        bindings: {
          SKILLS_SH_API_KEY: "test-key",
          GITHUB_TOKEN: "test-token",
          VOYAGE_API_KEY: "test-voyage",
          TYPESAFE_API_KEY: "test-jev",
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
    globalSetup: ["./tests/import-fixture.ts"],
    setupFiles: ["./tests/setup.ts"],
  },
});

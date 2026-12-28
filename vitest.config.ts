import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Vitest loads none of the per-mode env files the app's builds use
    // (vite.config.mts), so the one public value the code under test reads
    // is given here: src/lib/site-url.ts needs an origin.
    env: { VITE_SITE_URL: "https://skillbundle.dev" },
  },
  // `@/` (src/) and `@shared/` come from tsconfig.json's `paths`. Without
  // them any module a test reaches through an alias fails to resolve,
  // including app code pulled in indirectly (a route handler importing
  // `@/lib/shared-secret` is how it first surfaced).
  resolve: { tsconfigPaths: true },
});

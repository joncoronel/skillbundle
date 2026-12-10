import { defineConfig } from "vitest/config";

// convex-test runs Convex functions inside an edge-runtime VM so the
// Convex environment APIs (ctx.scheduler, ctx.db, etc.) behave as they
// would in production. Setting `environment: "edge-runtime"` ensures
// our test code runs in that same VM rather than the Node default.
export default defineConfig({
  test: {
    environment: "edge-runtime",
    // `@convex-dev/rate-limiter/test` ships as TypeScript using
    // `import.meta.glob`, so it has to be transformed rather than externalized.
    server: { deps: { inline: ["convex-test", "@convex-dev/rate-limiter"] } },
    include: ["tests/**/*.test.ts"],
    // Vitest loads none of the per-mode env files the app's builds use
    // (vite.config.mts), so the one public value the code under test reads
    // is given here: src/lib/site-url.ts needs an origin.
    env: { VITE_SITE_URL: "https://skillbundle.dev" },
  },
  // `@/` (src/) and `@convex/` come from tsconfig.json's `paths`. Without
  // them any module a test reaches through an alias fails to resolve,
  // including app code pulled in indirectly (a route handler importing
  // `@/lib/shared-secret` is how it first surfaced).
  resolve: { tsconfigPaths: true },
});

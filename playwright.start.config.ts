import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/**
 * The e2e suite against the TanStack Start app (`pnpm e2e:start`), beside
 * the default config's Next app. Same specs; the few that differ by app read
 * `E2E_APP` through e2e/instant.ts. When Start replaces Next (the switch,
 * docs/tanstack-start-migration.md), fold this into playwright.config.ts
 * and delete the Next branches.
 *
 * Set here, in the main process, before Playwright starts its workers, so
 * every spec sees it. The base config itself doesn't read it.
 */
process.env.E2E_APP = "start";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`;

export default defineConfig({
  ...base,
  // The production build, served by `vite preview` in workerd: what deploys,
  // with Workers Cache emulated locally. Builds need START_SITE_URL
  // (.env.local). `--host 127.0.0.1`: preview otherwise listens on ::1 only
  // on Windows, and Playwright waits on 127.0.0.1.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `pnpm start:build && pnpm start:preview --host 127.0.0.1 --port ${PORT} --strictPort`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 300_000,
      },
});

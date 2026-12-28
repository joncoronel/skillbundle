import fs from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// The app's build reads its env files itself, but the Playwright process gets
// nothing, so the Typesense host one spec checks is invisible without this.
// .env.staging.local holds the staging build's public values (VITE_*), which is the
// build under test. Inlined rather than pulling
// in dotenv: it's a handful of lines.
//
// Existing env always wins, so CI (which sets real secrets) is unaffected.
function loadEnvFile(name: string) {
  const file = path.join(process.cwd(), name);
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    if (process.env[key] !== undefined) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}
loadEnvFile(".env.local");
loadEnvFile(".env.staging.local");

// Port 3100, not 3200: `pnpm dev` usually holds 3200 during local development
// and the e2e server is a separate staging build. Overridable for CI or for
// pointing at an already-running server.
const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"]],
  use: { baseURL, trace: "on-first-retry" },
  projects: [
    // Signed-out: the instant-navigation, landmark, share-metadata,
    // floating-bar-clearance and skill-page guards. All are about the public catalog, which is the
    // traffic that matters for them.
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  // The staging build, served by
  // `vite preview` in workerd. Never the
  // production build. `--host 127.0.0.1`:
  // preview otherwise listens on ::1 only on Windows, and Playwright waits on
  // 127.0.0.1.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `node e2e/seed.mjs && pnpm build:staging && pnpm preview --host 127.0.0.1 --port ${PORT} --strictPort`,
        // A local, made-up catalog instead of the staging database
        // (cloudflare.config.ts).
        env: { LOCAL_CATALOG: "1" },
        url: baseURL,
        // A server that is already up may be an old build, or on another database.
        // Reuse one on purpose with E2E_BASE_URL.
        reuseExistingServer: false,
        timeout: 300_000,
      },
});

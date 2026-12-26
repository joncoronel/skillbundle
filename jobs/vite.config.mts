import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// Builds the jobs Worker described in cloudflare.config.ts. The mode picks the
// Worker and its database, and Vite's default is "production", so a build has to
// say which it wants: `pnpm build:jobs:staging` or `pnpm build:jobs:production`.
export default defineConfig(({ command, mode }) => {
  const explicit = process.argv.some((a) => /^(--mode|-m)(=|$)/.test(a));
  if (
    command === "build" &&
    !(explicit && ["staging", "production"].includes(mode))
  ) {
    throw new Error("Build with --mode staging or --mode production.");
  }
  return { plugins: [cloudflare({ types: { generate: false } })] };
});

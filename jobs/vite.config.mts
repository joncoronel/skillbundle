import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// Builds the jobs Worker described in cloudflare.config.ts.
export default defineConfig({
  plugins: [cloudflare({ types: { generate: false } })],
  resolve: { tsconfigPaths: true },
});

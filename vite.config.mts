import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// TanStack Start on Cloudflare Workers (migration branch; see
// docs/tanstack-start-migration.md). The Next app under `app/` still exists
// beside this and is the reference until each route is ported.

const root = fileURLToPath(new URL(".", import.meta.url));
const shim = (name: string) => `${root}src/shims/${name}`;

export default defineConfig(({ mode }) => {
  // The components read `process.env.NEXT_PUBLIC_*`, as Next inlines them.
  // Do the same at build time so they run unchanged in the browser bundle.
  const env = loadEnv(mode, root, "NEXT_PUBLIC_");
  const define = Object.fromEntries(
    Object.entries(env).map(([k, v]) => [
      `process.env.${k}`,
      JSON.stringify(v),
    ]),
  );

  return {
    define,
    resolve: {
      alias: [
        // Next APIs the shared components import. Each shim maps the one
        // thing this app uses onto TanStack Router, so components port
        // without edits. Replace with direct imports once Next is gone.
        { find: /^next\/link$/, replacement: shim("next-link.tsx") },
        { find: /^next\/navigation$/, replacement: shim("next-navigation.ts") },
        { find: /^next\/cache$/, replacement: shim("next-cache.ts") },
        { find: /^next\/error$/, replacement: shim("next-error.tsx") },
        { find: /^next\/dynamic$/, replacement: shim("next-dynamic.tsx") },
        { find: /^server-only$/, replacement: shim("server-only.ts") },
        { find: /^convex\/nextjs$/, replacement: shim("convex-nextjs.ts") },
        // Clerk is client-only here: pages are cached for everyone, so the
        // server never reads a session. `@clerk/react` has the same hooks.
        {
          find: /^@clerk\/nextjs\/errors$/,
          replacement: "@clerk/react/errors",
        },
        { find: /^@clerk\/nextjs$/, replacement: "@clerk/react" },
        { find: /^esm-env\/browser$/, replacement: shim("esm-env-browser.ts") },
        // The home page's signed-out repo match is a Next server action;
        // here it's a server function with the same call shape.
        {
          find: /^@\/app\/\(main\)\/actions$/,
          replacement: `${root}src/server/signed-out-repo-match.ts`,
        },
        // Settings' session list and revoke, likewise (src/server/settings.ts).
        {
          find: /^@\/app\/\(main\)\/settings\/actions$/,
          replacement: `${root}src/shims/settings-actions.ts`,
        },
        { find: /^@\//, replacement: root },
        { find: /^~\//, replacement: `${root}src/` },
      ],
    },
    server: { port: 3000 },
    plugins: [
      cloudflare({ viteEnvironment: { name: "ssr" } }),
      tanstackStart({ srcDirectory: "src" }),
      viteReact(),
      tailwindcss(),
    ],
  };
});

import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { FontaineTransform } from "fontaine";

// TanStack Start on Cloudflare Workers (migration branch; see
// docs/tanstack-start-migration.md). The Next app under `app/` still exists
// beside this and is the reference until each route is ported.

const root = fileURLToPath(new URL(".", import.meta.url));
const shim = (name: string) => `${root}src/shims/${name}`;

// The Start dev server's port. Not 3000: that is the Next dev server's.
const DEV_PORT = 3200;

export default defineConfig(({ command, mode }) => {
  // The components read `process.env.NEXT_PUBLIC_*`, as Next inlines them.
  // Do the same at build time so they run unchanged in the browser bundle.
  const env = loadEnv(mode, root, "NEXT_PUBLIC_");
  // The site's own origin (lib/site-url.ts): canonical URLs, og:image,
  // robots.txt and the sitemaps. Not `.env.local`'s NEXT_PUBLIC_SITE_URL,
  // which is the Next dev server's address. A build needs START_SITE_URL
  // (the deployed origin: the workers.dev URL now, the real domain after the
  // switch); the dev server is its own origin.
  if (command === "serve") {
    env.NEXT_PUBLIC_SITE_URL = `http://localhost:${DEV_PORT}`;
  } else {
    const { START_SITE_URL } = loadEnv(mode, root, "START_");
    if (!START_SITE_URL?.startsWith("https://")) {
      throw new Error(
        "Set START_SITE_URL (e.g. in .env.local) to the deployed https origin before building.",
      );
    }
    env.NEXT_PUBLIC_SITE_URL = START_SITE_URL;
  }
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
        // `next/og`'s ImageResponse on Satori + resvg WebAssembly, and the
        // OG fonts without node:fs, so lib/og/ runs unchanged.
        { find: /^next\/og$/, replacement: shim("next-og.ts") },
        // "Production" means a Vercel production deployment there; here,
        // any build, since every build is a deploy.
        {
          find: /^@\/lib\/deployment-env$/,
          replacement: shim("deployment-env.ts"),
        },
        // Analytics through the `@openpanel/web` instance, not Next's
        // `window.op` script tag (src/lib/openpanel.ts).
        { find: /^@\/lib\/analytics$/, replacement: shim("analytics.ts") },
        { find: /^@\//, replacement: root },
        { find: /^~\//, replacement: `${root}src/` },
      ],
    },
    server: { port: DEV_PORT },
    plugins: [
      ogFonts(),
      // The metric-matched fallback next/font made on Next: an "Allo
      // fallback" face, Arial with size-adjust and ascent/descent overrides
      // measured from the font file at build time, so text keeps its size
      // while Allo loads. Arial, as DESIGN.md section 3 rules. Font `src`
      // values in src/fonts.css are relative to it.
      FontaineTransform.vite({
        fallbacks: ["Arial"],
        resolvePath: (path) => `${root}src/${path.replace(/^\.\//, "")}`,
      }),
      cloudflare({ viteEnvironment: { name: "ssr" } }),
      tanstackStart({ srcDirectory: "src" }),
      viteReact(),
      tailwindcss(),
    ],
  };
});

/** lib/og/ imports its font loader as "./fonts", which reads the files with
 *  node:fs. A relative import can't be aliased, so this swaps it here. */
function ogFonts(): Plugin {
  const target = `${root}src/shims/og-fonts.ts`;
  return {
    name: "skillbundle:og-fonts",
    enforce: "pre",
    resolveId(source, importer) {
      if (source !== "./fonts" || !importer) return null;
      const from = importer.replaceAll("\\", "/");
      return from.includes("/lib/og/") ? target : null;
    },
  };
}

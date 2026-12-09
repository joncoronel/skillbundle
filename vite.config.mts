import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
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

// Environment variables, as TanStack Start's and Cloudflare's docs lay them
// out. Public values are `VITE_*`, read with `import.meta.env`; secrets have
// no prefix and are Worker secrets (`wrangler secret put`), read on the
// server with `process.env`. Each Vite mode is one Worker and has its own
// file ("Combining Cloudflare environments and Vite modes", Cloudflare's Vite
// plugin docs):
//
//   vite dev                      development  .env.development.local
//   vite build --mode staging     staging      .env.staging.local     -> skillbundle (workers.dev)
//   vite build --mode production  production   .env.production.local  -> skillbundle-production
//
// `.env.production` (committed, no secrets) sets CLOUDFLARE_ENV=production,
// which the Cloudflare plugin reads to pick wrangler.jsonc's `production`
// environment. Vite also loads `.env` and `.env.local` in EVERY mode, so a
// public value left there would leak a dev value into production wherever
// the production file lacks that key. checkBuildEnv() refuses that.
export default defineConfig(({ command, mode }) => {
  // The site's own origin (lib/site-url.ts): canonical URLs, og:image,
  // robots.txt, the sitemaps. Each build's file sets it; the dev server is
  // its own origin. Variables already in process.env beat the env files
  // (Vite's env docs), so this wins over any file.
  if (command === "serve") {
    process.env.VITE_SITE_URL = `http://localhost:${DEV_PORT}`;
  } else {
    checkBuildEnv(mode);
  }

  return {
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
      everyPublicValueSet(),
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

const BUILD_MODES = ["staging", "production"];

/** Refuses a build whose env files could put the wrong values in it. */
function checkBuildEnv(mode: string) {
  if (!BUILD_MODES.includes(mode)) {
    throw new Error(
      `Build with --mode staging or --mode production (got "${mode}"); see the env notes in vite.config.mts.`,
    );
  }
  // Loaded in every mode, so these may hold only what every build shares:
  // nothing public, and never the Worker choice.
  for (const file of [".env", ".env.local"]) {
    const path = `${root}${file}`;
    if (!existsSync(path)) continue;
    const bad = Object.keys(parseEnv(readFileSync(path, "utf8"))).filter(
      (k) => k.startsWith("VITE_") || k.startsWith("CLOUDFLARE_"),
    );
    if (bad.length) {
      throw new Error(
        `${file} is read by every build, so it can't hold ${bad.join(", ")}. Move them to .env.development.local / .env.staging.local / .env.production.local.`,
      );
    }
  }
  const env = loadEnv(mode, root, ["VITE_", "CLOUDFLARE_"]);
  if (!env.VITE_SITE_URL?.startsWith("https://")) {
    throw new Error(
      `Set VITE_SITE_URL in .env.${mode}.local to the deployed https origin.`,
    );
  }
  if (mode !== "production") return;
  if (env.CLOUDFLARE_ENV !== "production") {
    throw new Error(
      "A production build must target the production Worker: .env.production (committed) sets CLOUDFLARE_ENV=production.",
    );
  }
  if (!env.VITE_CLERK_PUBLISHABLE_KEY?.startsWith("pk_live_")) {
    throw new Error(
      "A production build needs Clerk's production key (pk_live_...).",
    );
  }
  // Cloudflare's Turnstile test site keys are 1x/2x/3x followed by 20 zeros.
  if (/^[123]x0{20}/.test(env.VITE_TURNSTILE_SITE_KEY ?? "")) {
    throw new Error("A production build needs the real Turnstile site key.");
  }
}

/** Fails a build that reads a `import.meta.env.VITE_*` value its env files
 *  don't set. Vite would quietly make it `undefined`, and the page would
 *  break only in the browser (the Polar IDs nearly shipped that way, Dec 9
 *  2026). Collects the names from our own source before Vite replaces them,
 *  so there is no list to keep up to date. */
/** Analytics is off outside production (src/lib/openpanel.ts makes no
 *  instance without a client id), so only production must set it. */
const OPTIONAL_OUTSIDE_PRODUCTION = ["VITE_OPENPANEL_CLIENT_ID"];

function everyPublicValueSet(): Plugin {
  const used = new Set<string>();
  let defined: Record<string, unknown> = {};
  let mode = "";
  return {
    name: "skillbundle:every-public-value-set",
    apply: "build",
    enforce: "pre",
    configResolved(config) {
      defined = config.env;
      mode = config.mode;
    },
    transform(code, id) {
      if (id.includes("/node_modules/")) return null;
      for (const m of code.matchAll(/import\.meta\.env\.(VITE_\w+)/g))
        used.add(m[1]);
      return null;
    },
    buildEnd() {
      const missing = [...used].filter(
        (k) =>
          !defined[k] &&
          !(mode !== "production" && OPTIONAL_OUTSIDE_PRODUCTION.includes(k)),
      );
      if (missing.length) {
        this.error(
          `Not set for this build: ${missing.join(", ")}. Add them to its .env.<mode>.local.`,
        );
      }
    },
  };
}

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

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { FontaineTransform } from "fontaine";

// TanStack Start on Cloudflare Workers. How the app is built, cached and
// deployed: docs/architecture.md.

const root = fileURLToPath(new URL(".", import.meta.url));
const shim = (name: string) => `${root}src/shims/${name}`;

// The dev server's port. (3200 dates from when the Next dev server held 3000.)
const DEV_PORT = 3200;

// Environment variables, as TanStack Start's and Cloudflare's docs lay them
// out. Public values are `VITE_*`, read with `import.meta.env`; secrets have
// no prefix and are Worker secrets (`cf workers secrets update`), read on
// the server with `process.env`. Each Vite mode is one Worker and has its own
// file:
//
//   vite dev                      development  .env.development.local
//   vite build --mode staging     staging      .env.staging.local     -> skillbundle (workers.dev)
//   vite build --mode production  production   .env.production.local  -> skillbundle-production
//
// The mode also picks the Worker: the Cloudflare plugin passes it to
// cloudflare.config.ts, which returns the production Worker for
// `production` and the staging one otherwise. Vite also loads `.env` and
// `.env.local` in EVERY mode, so a public value left there would leak a dev
// value into production wherever the production file lacks that key.
// checkBuildEnv() refuses that.
export default defineConfig(({ command, mode }) => {
  // The site's own origin (src/lib/site-url.ts): canonical URLs, og:image,
  // robots.txt, the sitemaps. Each build's file sets it; the dev server is
  // its own origin. Variables already in process.env beat the env files
  // (Vite's env docs), so this wins over any file.
  if (command === "serve") {
    process.env.VITE_SITE_URL = `http://localhost:${DEV_PORT}`;
  } else {
    checkBuildEnv(mode);
  }
  // Which database the pages read (src/lib/backend.ts). Written back to
  // process.env so cloudflare.config.ts connects the Worker to the same one.
  // Vite restarts in this same process when an env file changes, and a value in
  // process.env beats the file, so the one from last time goes first.
  if (process.env.BACKEND_FROM_FILE) delete process.env.VITE_BACKEND;
  const isFromFile = !process.env.VITE_BACKEND;
  // Production is on D1 (Dec 2026). Reverting this line puts it back on Convex, for as
  // long as that is kept.
  const backend =
    loadEnv(mode, root, "VITE_").VITE_BACKEND ||
    (mode === "production" ? "d1" : "convex");
  if (backend !== "convex" && backend !== "d1") {
    throw new Error(`VITE_BACKEND is "convex" or "d1" (got "${backend}").`);
  }
  process.env.VITE_BACKEND = backend;
  if (isFromFile) process.env.BACKEND_FROM_FILE = "1";

  return {
    resolve: {
      alias: [
        // number-flow's `esm-env/browser` says "browser" on the server, since
        // Workers resolve with the browser condition; see the shim.
        { find: /^esm-env\/browser$/, replacement: shim("esm-env-browser.ts") },
      ],
      // `@/` (src/) and `@convex/` come from tsconfig.json's `paths`, the one
      // copy. AGENTS.md "Path aliases" says why `@/` must stay src/.
      tsconfigPaths: true,
    },
    server: { port: DEV_PORT },
    plugins: [
      everyPublicValueSet(),
      // A metric-matched fallback for Allo: an "Allo fallback" face, Arial with
      // size-adjust and ascent/descent overrides measured from the font file at
      // build time, so text keeps its size while Allo loads. Arial, as
      // DESIGN.md section 3 rules. Font `src` values in src/fonts.css are
      // relative to it.
      FontaineTransform.vite({
        fallbacks: ["Arial"],
        // The mono has no metric fallback (DESIGN.md section 3); an Arial-sized
        // one would be the wrong shape for monospace anyway.
        skipFontFaceGeneration: (name) => name === "Google Sans Code fallback",
        resolvePath: (path) => `${root}src/${path.replace(/^\.\//, "")}`,
      }),
      cloudflare({
        viteEnvironment: { name: "ssr" },
        // The plugin would write .cloudflare/types/index.d.ts on every build:
        // 650 KB of workerd globals that would retype the browser code,
        // Convex and tests too. src/cloudflare-workers.d.ts declares the few
        // runtime APIs the app uses instead.
        types: { generate: false },
      }),
      tanstackStart({
        srcDirectory: "src",
        // Must match SERVER_FN_PATH in src/lib/server-fn-path.ts, which
        // robots.txt, the sitemap and getSkillDocument match against
        // (tests/server-fn-path.test.ts checks). A literal, not an import:
        // Vite's native config loader can't load an extensionless .ts import.
        serverFns: { base: "/_serverFn" },
      }),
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
  // nothing public.
  for (const file of [".env", ".env.local"]) {
    const path = `${root}${file}`;
    if (!existsSync(path)) continue;
    const bad = Object.keys(parseEnv(readFileSync(path, "utf8"))).filter((k) =>
      k.startsWith("VITE_"),
    );
    if (bad.length) {
      throw new Error(
        `${file} is read by every build, so it can't hold ${bad.join(", ")}. Move them to .env.development.local / .env.staging.local / .env.production.local.`,
      );
    }
  }
  const env = loadEnv(mode, root, "VITE_");
  if (!env.VITE_SITE_URL?.startsWith("https://")) {
    throw new Error(
      `Set VITE_SITE_URL in .env.${mode}.local to the deployed https origin.`,
    );
  }
  if (mode !== "production") return;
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
 *  break only in the browser (this nearly shipped once, Dec 9 2026). Collects the names from our own source before Vite replaces them,
 *  so there is no list to keep up to date. */
/** Values only production must set. Analytics is off without a client id
 *  (src/lib/openpanel.ts), and search reports itself unconfigured without
 *  Typesense (src/lib/search/typesense.ts, src/lib/typesense-required.ts), which CI's
 *  e2e job relies on when its Typesense secrets are absent. */
const OPTIONAL_OUTSIDE_PRODUCTION = [
  "VITE_OPENPANEL_CLIENT_ID",
  "VITE_TYPESENSE_HOST",
  "VITE_TYPESENSE_SEARCH_KEY",
  "VITE_TYPESENSE_COLLECTION",
];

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

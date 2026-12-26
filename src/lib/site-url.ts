/**
 * The site's public origin, with no trailing slash: `VITE_SITE_URL` from the
 * mode's env file (https://skillbundle.dev in production, the workers.dev
 * address on staging, the dev server's own address under `vite dev`; see
 * vite.config.mts). The build refuses to run without an https one.
 *
 * Needed absolute wherever nothing resolves a relative URL: the robots.txt
 * `Sitemap:` line and every sitemap `<loc>` (src/server/robots.ts,
 * src/lib/sitemap-files.ts), canonical and Open Graph URLs
 * (src/lib/page-head.ts, src/lib/og-meta.ts), and JSON-LD `@id`s (src/lib/structured-data.ts).
 *
 * Safe in browser code: `VITE_` values are inlined into both the server and
 * the browser bundle, so every import sees the same origin. (On Next this
 * file was server-only, because its Vercel fallback read a server-only
 * variable.)
 */
import { IS_PRODUCTION_DEPLOYMENT } from "./deployment-env";

/**
 * Trailing slash stripped so callers can always write `${SITE_URL}/path`
 * without producing `https://host//path` — which is a distinct URL to a
 * crawler, and would make every sitemap entry a soft duplicate of the page it
 * meant to point at.
 */
export const SITE_URL = import.meta.env.VITE_SITE_URL.replace(/\/+$/, "");

/**
 * A last check at runtime, on top of the build's own (vite.config.mts): a
 * wrong origin has no symptom anyone would notice. Every page renders
 * normally, and the damage is confined to files nobody opens: a robots.txt
 * advertising a sitemap on the wrong host, and thousands of `<loc>` entries pointing
 * at one. Skipped under `vite dev`, which is http by design
 * (src/lib/deployment-env.ts).
 */
if (IS_PRODUCTION_DEPLOYMENT && !SITE_URL.startsWith("https://")) {
  throw new Error(
    `VITE_SITE_URL must be an https origin in production (got "${SITE_URL}"). ` +
      `robots.txt and sitemap.xml embed it absolutely, so a wrong value makes both inert.`,
  );
}

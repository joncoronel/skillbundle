/**
 * Which database this build reads: Cloudflare's D1, or Convex.
 *
 * `VITE_BACKEND` is fixed when the app is built, so the code for the other one is
 * left out. Unset means D1 in production
 * and Convex elsewhere (vite.config.mts). Both answer in the shapes of
 * src/lib/catalog-types.ts, so the pages can't tell. Goes away with Convex
 * (plans/012-move-off-convex.md, step 7).
 */
export const USE_D1 = import.meta.env.VITE_BACKEND === "d1";

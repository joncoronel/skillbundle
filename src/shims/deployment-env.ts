/**
 * lib/deployment-env.ts for the Start app. On Next, "production" means a
 * Vercel production deployment (`VERCEL_ENV`), because preview builds ran the
 * same code against the same Convex. Here every `vite build` is a deploy, so
 * a build is production and the dev server is not. Gates the full sitemap
 * walk and the https check on SITE_URL.
 */
export const IS_PRODUCTION_DEPLOYMENT = import.meta.env.PROD;

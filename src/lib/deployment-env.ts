/**
 * Is this a deployed build (staging or production), as opposed to the dev
 * server? Every `vite build` is a deploy, so a build counts and `vite dev`
 * does not.
 *
 * One predicate, two consumers that both degrade silently when it is wrong:
 *
 *   - `src/lib/sitemap-files.ts` gates the full catalog walk on it. False when it
 *     should be true means production ships a truncated sitemap, still
 *     well-formed XML, so nothing downstream notices.
 *   - `src/lib/site-url.ts` gates its https-origin guard on it. False when it
 *     should be true means the guard goes quiet and robots.txt plus every
 *     `<loc>` can ship pointing at localhost.
 *
 * Hence one exported constant rather than the same check written twice.
 * `src/lib/sitemap-files.ts` logs the branch it took, which is the only trace
 * either failure leaves. (On Vercel this was `VERCEL_ENV === "production"`,
 * because preview builds ran the same code against the same Convex.)
 */
export const IS_PRODUCTION_DEPLOYMENT = import.meta.env.PROD;

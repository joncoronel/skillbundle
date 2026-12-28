/**
 * Is this a deployed build (staging or production), as opposed to the dev
 * server? Every `vite build` is a deploy, so a build counts and `vite dev`
 * does not.
 *
 * `src/lib/site-url.ts` gates its https-origin guard on it. False when it should be
 * true means the guard goes quiet, and robots.txt plus every `<loc>` can ship pointing
 * at localhost.
 */
export const IS_PRODUCTION_DEPLOYMENT = import.meta.env.PROD;

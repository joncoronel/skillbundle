/**
 * The path TanStack Start serves server functions under: `serverFns.base`
 * in vite.config.mts, plus the trailing slash Start adds. robots.txt and the
 * sitemap's reserved segments match against it. The config keeps its own
 * literal, and tests/server-fn-path.test.ts fails if the two differ.
 */
export const SERVER_FN_PATH = "/_serverFn/";

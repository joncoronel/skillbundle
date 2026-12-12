/**
 * The path TanStack Start serves server functions under: `serverFns.base`
 * in vite.config.mts, plus the trailing slash Start adds. robots.txt, the
 * sitemap's reserved segments and `getSkillDocument`
 * (src/server/skill-page.ts) match against it. The config keeps its own
 * literal, and tests/server-fn-path.test.ts fails if the two differ.
 */
export const SERVER_FN_PATH = "/_serverFn/";

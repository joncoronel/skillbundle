/**
 * The path TanStack Start serves server functions under: its default base,
 * which vite.config.mts leaves alone (`tanstackStart()` gets no
 * `serverFns.base`). Set one there and this must change with it, or
 * robots.txt stops covering the data calls and `getSkillDocument`
 * (src/server/skill-page.ts) stops caching its own responses.
 */
export const SERVER_FN_PATH = "/_serverFn/";

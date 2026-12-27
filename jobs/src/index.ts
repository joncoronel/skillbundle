// The jobs Worker (plans/012-move-off-convex.md): everything that runs on a
// schedule. It has no public address, so `fetch` answers nothing.
export { ClearPages } from "./clear-pages";
export { DailySync } from "./daily-sync";
export { HourlyLists } from "./leaderboards";
export { ImportData, ImportFiles } from "./import-data";

export default {
  fetch: () => new Response(null, { status: 404 }),
} satisfies ExportedHandler;

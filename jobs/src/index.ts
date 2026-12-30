// The jobs Worker: everything that runs on a schedule. It has no public address, so `fetch` answers nothing.
export { AddRequested } from "./add-requested";
export { ClearPages } from "./clear-pages";
export { DailySync } from "./daily-sync";
export { HourlyLists } from "./leaderboards";
export { RebuildSearch } from "./rebuild-search";

export default {
  fetch: () => new Response(null, { status: 404 }),
} satisfies ExportedHandler;

import { createFileRoute } from "@tanstack/react-router";
import { AdminPage } from "@/pages/dev/admin-page";
import { useHydrated } from "@/hooks/use-hydrated";
import { staticPageCacheHeaders } from "@/server/cache-headers";

/** The admin page. The server renders an empty shell, the same for everyone: what it
 *  shows is loaded in the browser, from src/server/admin/api.ts. */
export const Route = createFileRoute("/_main/dev/")({
  headers: () => staticPageCacheHeaders(),
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: DevPage,
});

function DevPage() {
  return useHydrated() ? <AdminPage /> : null;
}

import { lazy, Suspense } from "react";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { useHydrated } from "@/hooks/use-hydrated";
import { staticPageCacheHeaders } from "@/server/cache-headers";

// Lazy, so Clerk is only ever downloaded on /dev.
const DevAuth = lazy(() => import("@/components/dev-auth"));

/** Admin pages. The server renders an empty shell (it never reads a session);
 *  the browser then signs in and checks for an admin. */
export const Route = createFileRoute("/_main/dev")({
  headers: () => staticPageCacheHeaders(),
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: DevLayout,
});

function DevLayout() {
  const hydrated = useHydrated();
  if (!hydrated) return null;
  return (
    <Suspense fallback={null}>
      <DevAuth>
        <Outlet />
      </DevAuth>
    </Suspense>
  );
}

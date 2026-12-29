import { createRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { QueryClient } from "@tanstack/react-query";
import MainLayout from "@/pages/main-layout";
import NotFound from "@/pages/not-found";
import { DefaultRouteError } from "./lib/route-errors";
import { routeTree } from "./routeTree.gen";
import { setUpPageTransitions } from "./lib/page-transition";
import { parsePlainSearch, stringifyPlainSearch } from "./lib/plain-search";

export function getRouter() {
  // One per router, so a server render never shares a cache with another request.
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    // Load a route's code and data on hover, so the click usually has nothing
    // to wait for.
    defaultPreload: "intent",
    // Loader data is cached by React Query; let it decide freshness.
    defaultPreloadStaleTime: 0,
    // Show a route's skeleton at once rather than after Start's 1s default,
    // so a navigation responds immediately.
    defaultPendingMs: 0,
    defaultPendingMinMs: 0,
    scrollRestoration: true,
    // Plain-string search params (see src/lib/plain-search.ts).
    parseSearch: parsePlainSearch,
    stringifySearch: stringifyPlainSearch,
    // Every route's error boundary: the error page bodies, inside the
    // layout, with "Try again" re-running the loaders (src/lib/route-errors.tsx).
    defaultErrorComponent: DefaultRouteError,
    // URLs no route matches. Same page as the main layout's 404, in the same
    // chrome.
    defaultNotFoundComponent: () => (
      <MainLayout>
        <NotFound />
      </MainLayout>
    ),
  });

  setupRouterSsrQueryIntegration({ router, queryClient });
  if (typeof document !== "undefined") setUpPageTransitions(router);
  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}

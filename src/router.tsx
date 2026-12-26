import { createRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { QueryClient } from "@tanstack/react-query";
import { ConvexReactClient } from "convex/react";
import { ConvexQueryClient } from "@convex-dev/react-query";
import MainLayout from "@/pages/main-layout";
import NotFound from "@/pages/not-found";
import { DefaultRouteError } from "./lib/route-errors";
import { routeTree } from "./routeTree.gen";
import { parsePlainSearch, stringifyPlainSearch } from "./lib/plain-search";

export function getRouter() {
  const url = import.meta.env.VITE_CONVEX_URL;
  if (!url) throw new Error("Missing VITE_CONVEX_URL");

  // One set of clients per router, so a server render never shares a cache
  // with another request.
  const convexClient = new ConvexReactClient(url, {
    unsavedChangesWarning: false,
  });
  const convexQueryClient = new ConvexQueryClient(convexClient);
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        queryKeyHashFn: convexQueryClient.hashFn(),
        queryFn: convexQueryClient.queryFn(),
      },
    },
  });
  convexQueryClient.connect(queryClient);

  const router = createRouter({
    routeTree,
    context: {
      queryClient,
      convexClient,
    },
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
  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}

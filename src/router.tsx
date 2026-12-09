import { createRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { QueryClient } from "@tanstack/react-query";
import { ConvexReactClient } from "convex/react";
import { ConvexQueryClient } from "@convex-dev/react-query";
import MainLayout from "@/app/(main)/layout";
import NotFound from "@/app/(main)/not-found";
import { DefaultRouteError } from "./lib/route-errors";
import { routeTree } from "./routeTree.gen";
import { parsePlainSearch, stringifyPlainSearch } from "./lib/plain-search";
import type { AuthState } from "./lib/auth-gates";

export function getRouter() {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) throw new Error("Missing NEXT_PUBLIC_CONVEX_URL");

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
    // `auth` is Clerk's state, filled in by AuthStateSync in the browser and
    // "unknown" on the server (see src/lib/auth-gates.tsx).
    context: {
      queryClient,
      convexClient,
      auth: { status: "unknown" } as AuthState,
    },
    // Load a route's code and data on hover, so the click usually has nothing
    // to wait for.
    defaultPreload: "intent",
    // Loader data is cached by React Query; let it decide freshness.
    defaultPreloadStaleTime: 0,
    // Show a route's skeleton at once rather than after Start's 1s default.
    // This is what today's instant App Shell feels like.
    defaultPendingMs: 0,
    defaultPendingMinMs: 0,
    scrollRestoration: true,
    // Plain-string search params, as on Next (see src/lib/plain-search.ts).
    parseSearch: parsePlainSearch,
    stringifySearch: stringifyPlainSearch,
    // URLs no route matches (including the ones not ported yet). Same page as
    // the (main) layout's 404, in the same chrome.
    // Every route's error boundary: Next's error.tsx bodies, inside the
    // layout, with "Try again" re-running the loaders (src/lib/route-errors.tsx).
    defaultErrorComponent: DefaultRouteError,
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

import { useCallback, useEffect } from "react";
import {
  useRouter,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useQueryErrorResetBoundary } from "@tanstack/react-query";
import MainError from "~/pages/main-error";
import AuthError from "~/pages/auth/error";
import { RouteErrorBody } from "@/components/route-error-body";

/**
 * The route-level error pages: Next's `error.tsx` files, on TanStack Router.
 *
 * TanStack gives EVERY route its own error boundary, using the router's
 * `defaultErrorComponent` unless the route names one. So a page whose loader
 * throws is caught by its own boundary, inside its parent layout, and the
 * header survives, as it did on Next. That is why the page body below is
 * the router default (src/router.tsx) rather than an `errorComponent` on the
 * `_main` layout: the page's own default boundary would catch the error
 * first, and a layout's boundary replaces the layout too.
 *
 *   inside /_auth → src/pages/auth/error.tsx, which supplies its own <main>
 *   anywhere else → src/pages/main-error.tsx; the main layout supplies <main>
 *   root          → RootRouteError, a last resort for a failure in the
 *                   providers themselves (what app/global-error.tsx was).
 *                   It renders inside the document shell
 *                   (src/routes/__root.tsx), so the stylesheet still applies.
 *
 * "Try again" is `router.invalidate()`, not the boundary's `reset()`:
 * TanStack's docs say `reset()` only clears the boundary and does not re-run
 * the loader, which is what failed (Next's `retry()` vs `reset()` again). The
 * query reset is from TanStack's router + Query guide: pages read their data
 * with `useSuspenseQuery`, and a query that failed while rendering stays
 * failed until its error boundary is reset.
 *
 * A failed server render is a 500, and src/server.ts makes every 5xx
 * uncacheable, so Workers Cache never keeps an error page.
 */

function useRetry() {
  const router = useRouter();
  const queryErrorResetBoundary = useQueryErrorResetBoundary();
  useEffect(() => {
    queryErrorResetBoundary.reset();
  }, [queryErrorResetBoundary]);
  return useCallback(() => void router.invalidate(), [router]);
}

/** Next's error pages expect an `Error`; a route can throw anything. */
function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/** The router's `defaultErrorComponent`: the page body for whichever group
 *  the failing route is in. */
export function DefaultRouteError({ error }: ErrorComponentProps) {
  const retry = useRetry();
  const inAuth = useRouterState({
    select: (s) => s.matches.some((m) => m.routeId === "/_auth"),
  });
  const Body = inAuth ? AuthError : MainError;
  return <Body error={asError(error)} retry={retry} />;
}

/** The root route's `errorComponent`: the providers themselves failed, so no
 *  layout is drawn around it and it supplies the <main>. */
export function RootRouteError({ error }: ErrorComponentProps) {
  const retry = useRetry();
  return (
    <main>
      <RouteErrorBody
        error={asError(error)}
        retry={retry}
        description="The page failed to load. It's usually temporary. Try again, or go back home."
      />
    </main>
  );
}

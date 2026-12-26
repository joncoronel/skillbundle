import { useCallback, useEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import { useQueryErrorResetBoundary } from "@tanstack/react-query";
import MainError from "@/pages/main-error";
import { RouteErrorBody } from "@/components/route-error-body";

/**
 * The route-level error pages.
 *
 * TanStack gives EVERY route its own error boundary, using the router's
 * `defaultErrorComponent` unless the route names one. So a page whose loader
 * throws is caught by its own boundary, inside its parent layout, and the
 * header survives. That is why the page body below is
 * the router default (src/router.tsx) rather than an `errorComponent` on the
 * `_main` layout: the page's own default boundary would catch the error
 * first, and a layout's boundary replaces the layout too.
 *
 *   any page → src/pages/main-error.tsx; the main layout supplies <main>
 *   root     → RootRouteError, a last resort for a failure in the
 *                   providers themselves.
 *                   It renders inside the document shell
 *                   (src/routes/__root.tsx), so the stylesheet still applies.
 *
 * "Try again" is `router.invalidate()`, not the boundary's `reset()`:
 * TanStack's docs say `reset()` only clears the boundary and does not re-run
 * the loader, which is what failed. The
 * query reset is from TanStack's router + Query guide: pages read their data
 * with `useSuspenseQuery`, and a query that failed while rendering stays
 * failed until its error boundary is reset.
 *
 * A failed server render is a 500, and src/server.ts makes every 5xx
 * uncacheable, so Workers Cache never keeps an error page.
 */

/** Re-runs the route loaders; the promise settles when they have. Also used by
 *  src/components/data-error-boundary.tsx. */
export function useRetry() {
  const router = useRouter();
  const queryErrorResetBoundary = useQueryErrorResetBoundary();
  useEffect(() => {
    queryErrorResetBoundary.reset();
  }, [queryErrorResetBoundary]);
  return useCallback(() => router.invalidate(), [router]);
}

/** The router's `defaultErrorComponent`. */
export function DefaultRouteError() {
  return <MainError retry={useRetry()} />;
}

/** The root route's `errorComponent`: the providers themselves failed, so no
 *  layout is drawn around it and it supplies the <main>. */
export function RootRouteError() {
  const retry = useRetry();
  return (
    <main>
      <RouteErrorBody
        retry={retry}
        description="The page failed to load. It's usually temporary. Try again, or go back home."
      />
    </main>
  );
}

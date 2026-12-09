"use client";

import { RouteErrorBody } from "@/components/route-error-body";

/**
 * Error page body for every user-facing page: home, compare, official,
 * pricing, add, dashboard, settings, the catalog routes, and bundle.
 * src/lib/route-errors.tsx uses it for any route outside `/_auth`.
 *
 * It renders *inside* the main layout (src/pages/main-layout.tsx), so
 * AppHeader and the bundle bar survive and the user can navigate away instead
 * of hitting a dead page. src/lib/route-errors.tsx explains how.
 *
 * `retry` re-runs the route's loader rather than only clearing the boundary:
 * the realistic failure here is a Convex read throwing in a loader, and
 * clearing the boundary alone would re-render the same failed data.
 */
export default function MainError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <RouteErrorBody
      error={error}
      retry={retry}
      description="This page failed to load. It's usually temporary. Try again, or go back home."
    />
  );
}

import { RouteErrorBody } from "@/components/route-error-body";

/**
 * Error page body for every page (src/lib/route-errors.tsx).
 *
 * It renders *inside* the main layout (src/pages/main-layout.tsx), so
 * AppHeader and the selection bar survive and the user can navigate away instead
 * of hitting a dead page. src/lib/route-errors.tsx explains how.
 *
 * `retry` re-runs the route's loader rather than only clearing the boundary:
 * the realistic failure here is a database read throwing in a loader, and
 * clearing the boundary alone would re-render the same failed data.
 */
export default function MainError({ retry }: { retry: () => Promise<void> }) {
  return (
    <RouteErrorBody
      retry={retry}
      description="This page failed to load. It's usually temporary. Try again, or go back home."
    />
  );
}

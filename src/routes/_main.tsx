import { createFileRoute, Outlet } from "@tanstack/react-router";
import MainLayout from "@/app/(main)/layout";
import NotFound from "@/app/(main)/not-found";

// The (main) group's chrome: skip link, header, <main>, footer, bundle bar.
// Reused as-is from the Next app; it is plain React apart from next/link and
// next/navigation, which the shims cover.
//
// `notFoundComponent` puts the site's 404 inside that chrome, as Next's
// app/(main)/not-found.tsx does, for a skill or tab that doesn't exist.
export const Route = createFileRoute("/_main")({
  component: () => (
    <MainLayout>
      <Outlet />
    </MainLayout>
  ),
  notFoundComponent: () => (
    <MainLayout>
      <NotFound />
    </MainLayout>
  ),
});

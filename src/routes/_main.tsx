import { createFileRoute, Outlet } from "@tanstack/react-router";
import MainLayout from "@/pages/main-layout";
import NotFound from "@/pages/not-found";

// The main layout's chrome: skip link, header, <main>, footer, selection bar.
// The layout itself is src/pages/main-layout.tsx.
//
// `notFoundComponent` puts the site's 404 (src/pages/not-found.tsx) inside
// that chrome, for a skill or tab that doesn't exist.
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

import { createFileRoute, Outlet } from "@tanstack/react-router";
import MainLayout from "@/app/(main)/layout";

// The (main) group's chrome: skip link, header, <main>, footer, bundle bar.
// Reused as-is from the Next app; it is plain React apart from next/link and
// next/navigation, which the shims cover.
export const Route = createFileRoute("/_main")({
  component: () => (
    <MainLayout>
      <Outlet />
    </MainLayout>
  ),
});

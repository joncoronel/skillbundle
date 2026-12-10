import { createFileRoute, Outlet } from "@tanstack/react-router";
import AuthLayout from "@/pages/auth/layout";

// The (auth) group: sign-in and sign-up, without the main header and footer.
export const Route = createFileRoute("/_auth")({
  component: () => (
    <AuthLayout>
      <Outlet />
    </AuthLayout>
  ),
});

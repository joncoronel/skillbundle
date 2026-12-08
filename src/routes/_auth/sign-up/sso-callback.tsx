import { createFileRoute } from "@tanstack/react-router";
import Page from "@/app/(auth)/sign-up/sso-callback/page";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (app/(auth)/sign-up/sso-callback/page.tsx), rendered as-is.
export const Route = createFileRoute("/_auth/sign-up/sso-callback")({
  headers: () => staticPageCacheHeaders(),
  component: Page,
});

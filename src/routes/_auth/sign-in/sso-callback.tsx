import { createFileRoute } from "@tanstack/react-router";
import Page from "~/pages/auth/sign-in/sso-callback/page";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The page body is src/pages/auth/sign-in/sso-callback/page.tsx.
export const Route = createFileRoute("/_auth/sign-in/sso-callback")({
  headers: () => staticPageCacheHeaders(),
  component: Page,
});

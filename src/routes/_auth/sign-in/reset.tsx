import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "~/pages/auth/sign-in/reset/page";
import { headFromMetadata } from "~/lib/next-metadata";
import { staticPageCacheHeaders } from "~/server/cache-headers";
import { redirectIfSignedIn } from "~/lib/auth-gates";

// Already signed in leaves (proxy.ts's isAuthRoute rule): see redirectIfSignedIn.
// The Next page (src/pages/auth/sign-in/reset/page.tsx), rendered as-is.
export const Route = createFileRoute("/_auth/sign-in/reset")({
  staticData: { authGuard: true },
  beforeLoad: redirectIfSignedIn,
  headers: () => staticPageCacheHeaders(),
  head: () => headFromMetadata(metadata),
  component: Page,
});

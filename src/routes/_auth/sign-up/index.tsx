import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "~/pages/auth/sign-up/page";
import { headFromMetadata } from "~/lib/page-metadata";
import { staticPageCacheHeaders } from "~/server/cache-headers";
import { redirectIfSignedIn } from "~/lib/auth-gates";

// Already signed in leaves: see redirectIfSignedIn.
// The page body is src/pages/auth/sign-up/page.tsx.
export const Route = createFileRoute("/_auth/sign-up/")({
  staticData: { authGuard: true },
  beforeLoad: redirectIfSignedIn,
  headers: () => staticPageCacheHeaders(),
  head: () => headFromMetadata(metadata),
  component: Page,
});

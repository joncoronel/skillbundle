import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "@/app/(auth)/sign-in/reset/page";
import { headFromMetadata } from "~/lib/next-metadata";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (app/(auth)/sign-in/reset/page.tsx), rendered as-is.
export const Route = createFileRoute("/_auth/sign-in/reset")({
  headers: () => staticPageCacheHeaders(),
  head: () => headFromMetadata(metadata),
  component: Page,
});

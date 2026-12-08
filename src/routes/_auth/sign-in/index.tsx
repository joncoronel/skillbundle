import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "@/app/(auth)/sign-in/page";
import { headFromMetadata } from "~/lib/next-metadata";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (app/(auth)/sign-in/page.tsx), rendered as-is.
export const Route = createFileRoute("/_auth/sign-in/")({
  headers: () => staticPageCacheHeaders(),
  head: () => headFromMetadata(metadata),
  component: Page,
});

import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "@/app/(auth)/sign-up/page";
import { headFromMetadata } from "~/lib/next-metadata";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (app/(auth)/sign-up/page.tsx), rendered as-is.
export const Route = createFileRoute("/_auth/sign-up/")({
  headers: () => staticPageCacheHeaders(),
  head: () => headFromMetadata(metadata),
  component: Page,
});

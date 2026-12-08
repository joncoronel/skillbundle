import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "@/app/(main)/privacy/page";
import { headFromMetadata } from "~/lib/next-metadata";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (app/(main)/privacy/page.tsx), rendered as-is.
export const Route = createFileRoute("/_main/privacy")({
  headers: () => staticPageCacheHeaders(),
  head: () => headFromMetadata(metadata),
  component: Page,
});

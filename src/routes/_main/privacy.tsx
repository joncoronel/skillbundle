import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "~/pages/privacy/page";
import { headFromMetadata } from "~/lib/page-metadata";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (src/pages/privacy/page.tsx), rendered as-is.
export const Route = createFileRoute("/_main/privacy")({
  headers: () => staticPageCacheHeaders(),
  head: () => headFromMetadata(metadata),
  component: Page,
});

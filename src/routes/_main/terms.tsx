import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "~/pages/terms/page";
import { headFromMetadata } from "~/lib/page-metadata";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (src/pages/terms/page.tsx), rendered as-is.
export const Route = createFileRoute("/_main/terms")({
  headers: () => staticPageCacheHeaders(),
  head: () => headFromMetadata(metadata),
  component: Page,
});

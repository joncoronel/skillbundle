import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "~/pages/bundle/local/page";
import { headFromMetadata } from "~/lib/next-metadata";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (src/pages/bundle/local/page.tsx), rendered as-is.
export const Route = createFileRoute("/_main/bundle/local")({
  headers: () => staticPageCacheHeaders(),
  head: () => headFromMetadata(metadata),
  component: Page,
});

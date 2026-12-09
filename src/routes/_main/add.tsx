import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "~/pages/add/page";
import { headFromMetadata } from "~/lib/next-metadata";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (src/pages/add/page.tsx), rendered as-is.
export const Route = createFileRoute("/_main/add")({
  headers: () => staticPageCacheHeaders(),
  head: () => headFromMetadata(metadata),
  component: Page,
});

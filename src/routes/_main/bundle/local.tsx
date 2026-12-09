import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "~/pages/bundle/local/page";
import { headFromMetadata } from "~/lib/page-metadata";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The page body is src/pages/bundle/local/page.tsx.
export const Route = createFileRoute("/_main/bundle/local")({
  headers: () => staticPageCacheHeaders(),
  head: () => headFromMetadata(metadata),
  component: Page,
});

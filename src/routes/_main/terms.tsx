import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "@/pages/terms/page";
import { pageHead } from "@/lib/page-head";
import { staticPageCacheHeaders } from "@/server/cache-headers";

// The page body is src/pages/terms/page.tsx.
export const Route = createFileRoute("/_main/terms")({
  headers: () => staticPageCacheHeaders(),
  head: () => pageHead(metadata),
  component: Page,
});

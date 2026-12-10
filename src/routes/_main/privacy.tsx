import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "@/pages/privacy/page";
import { pageHead } from "@/lib/page-head";
import { staticPageCacheHeaders } from "@/server/cache-headers";

// The page body is src/pages/privacy/page.tsx.
export const Route = createFileRoute("/_main/privacy")({
  headers: () => staticPageCacheHeaders(),
  head: () => pageHead(metadata),
  component: Page,
});

import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "~/pages/bundle/local/page";
import { pageHead } from "~/lib/page-head";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The page body is src/pages/bundle/local/page.tsx.
export const Route = createFileRoute("/_main/bundle/local")({
  headers: () => staticPageCacheHeaders(),
  head: () => pageHead(metadata),
  component: Page,
});

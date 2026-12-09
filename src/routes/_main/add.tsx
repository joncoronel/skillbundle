import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "~/pages/add/page";
import { pageHead } from "~/lib/page-head";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The page body is src/pages/add/page.tsx.
export const Route = createFileRoute("/_main/add")({
  headers: () => staticPageCacheHeaders(),
  head: () => pageHead(metadata),
  component: Page,
});

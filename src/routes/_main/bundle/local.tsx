import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "@/app/(main)/bundle/local/page";
import { headFromMetadata } from "~/lib/next-metadata";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (app/(main)/bundle/local/page.tsx), rendered as-is.
export const Route = createFileRoute("/_main/bundle/local")({
  headers: () => staticPageCacheHeaders(),
  head: () => headFromMetadata(metadata),
  component: Page,
});

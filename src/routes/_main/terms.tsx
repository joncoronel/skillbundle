import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "@/app/(main)/terms/page";
import { headFromMetadata } from "~/lib/next-metadata";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (app/(main)/terms/page.tsx), rendered as-is.
export const Route = createFileRoute("/_main/terms")({
  headers: () => staticPageCacheHeaders(),
  head: () => headFromMetadata(metadata),
  component: Page,
});

import { createFileRoute } from "@tanstack/react-router";
import Page from "~/pages/dashboard/page";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The page body is src/pages/dashboard/page.tsx.
export const Route = createFileRoute("/_main/dashboard")({
  headers: () => staticPageCacheHeaders(),
  component: Page,
});

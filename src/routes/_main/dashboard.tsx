import { createFileRoute } from "@tanstack/react-router";
import Page from "@/app/(main)/dashboard/page";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (app/(main)/dashboard/page.tsx), rendered as-is.
export const Route = createFileRoute("/_main/dashboard")({
  headers: () => staticPageCacheHeaders(),
  component: Page,
});

import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "@/app/(main)/pricing/page";
import { headFromMetadata } from "~/lib/next-metadata";
import { ogImageMeta } from "~/lib/og-meta";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (app/(main)/pricing/page.tsx), rendered as-is.
export const Route = createFileRoute("/_main/pricing")({
  headers: () => staticPageCacheHeaders(),
  head: () => {
    const head = headFromMetadata(metadata);
    head.meta.push(
      ...ogImageMeta("/pricing/opengraph-image", "SkillBundle pricing"),
    );
    return head;
  },
  component: Page,
});

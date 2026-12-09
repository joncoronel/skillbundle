import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "~/pages/pricing/page";
import { headFromMetadata } from "~/lib/page-metadata";
import { ogImageMeta } from "~/lib/og-meta";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (src/pages/pricing/page.tsx), rendered as-is.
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

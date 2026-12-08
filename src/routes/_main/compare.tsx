import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "@/app/(main)/compare/page";
import { headFromMetadata } from "~/lib/next-metadata";
import { ogImageMeta } from "~/lib/og-meta";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The Next page (app/(main)/compare/page.tsx), rendered as-is.
export const Route = createFileRoute("/_main/compare")({
  headers: () => staticPageCacheHeaders(),
  head: () => {
    const head = headFromMetadata(metadata);
    head.meta.push(
      ...ogImageMeta(
        "/compare/opengraph-image",
        "Compare skills on SkillBundle",
      ),
    );
    return head;
  },
  component: Page,
});

import { createFileRoute } from "@tanstack/react-router";
import Page, { metadata } from "@/pages/compare/page";
import { pageHead } from "@/lib/page-head";
import { ogImageMeta } from "@/lib/og-meta";
import { staticPageCacheHeaders } from "@/server/cache-headers";

// The page body is src/pages/compare/page.tsx.
export const Route = createFileRoute("/_main/compare")({
  headers: () => staticPageCacheHeaders(),
  head: () => {
    const head = pageHead(metadata);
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

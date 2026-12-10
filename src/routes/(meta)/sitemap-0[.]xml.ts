import { createFileRoute } from "@tanstack/react-router";
import { sitemapFile } from "@/server/sitemap-file";

// See src/server/sitemap-file.ts.
export const Route = createFileRoute("/(meta)/sitemap-0.xml")({
  server: { handlers: { GET: () => sitemapFile(0) } },
});

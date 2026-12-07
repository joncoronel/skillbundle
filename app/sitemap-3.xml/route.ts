import { sitemapFileResponse } from "@/lib/sitemap-files";

// One of the split sitemap files. See SITEMAP_FILES in lib/sitemap-entries.ts.
export function GET(): Promise<Response> {
  return sitemapFileResponse(3);
}

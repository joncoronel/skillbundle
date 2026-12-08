import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/sitemap.xml/route";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// The sitemap index (app/sitemap.xml/route.ts). It reads nothing, so it
// changes only with a deploy.
export const Route = createFileRoute("/(meta)/sitemap.xml")({
  server: {
    handlers: {
      GET: () => withHeaders(GET(), staticPageCacheHeaders()),
    },
  },
});

function withHeaders(res: Response, headers: Record<string, string>) {
  for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
  return res;
}

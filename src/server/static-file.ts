import { staticPageCacheHeaders } from "./cache-headers";

/**
 * A file the Next app serves from `app/` by convention (favicon.ico,
 * icon.svg, apple-icon.png). They stay there for Next, which refuses a
 * same-named file in `public/`, so the Start app bundles them (`?inline`)
 * and serves them from a route. Cached like a static page.
 */
export function staticFile(dataUrl: string, contentType: string): Response {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return new Response(bytes, {
    headers: { "Content-Type": contentType, ...staticPageCacheHeaders() },
  });
}

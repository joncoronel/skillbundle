import { staticPageCacheHeaders } from "./cache-headers";

/**
 * A file bundled from src/assets (`?inline`) and served from a route
 * (favicon.ico, icon.svg, apple-icon.png). Cached like a static page.
 */
export function staticFile(dataUrl: string, contentType: string): Response {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return new Response(bytes, {
    headers: { "Content-Type": contentType, ...staticPageCacheHeaders() },
  });
}

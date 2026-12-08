import { SITE_URL } from "@/lib/site-url";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og/theme";

/**
 * The tags Next adds for an `opengraph-image` file: `og:image` with its alt,
 * type and size, and the same picture as `twitter:image` (Next falls back to
 * the Open Graph image when a page sets no Twitter one). `path` is the image
 * route (src/routes/(og)/), relative to the site.
 *
 * The root route sets the site-wide card; a page that has its own sets this
 * again, and the router keeps the deepest route's tag of each name.
 */
export function ogImageMeta(
  path: string,
  alt: string,
): Record<string, string>[] {
  const url = `${SITE_URL}${path}`;
  return [
    { property: "og:image", content: url },
    { property: "og:image:alt", content: alt },
    { property: "og:image:type", content: OG_CONTENT_TYPE },
    { property: "og:image:width", content: String(OG_SIZE.width) },
    { property: "og:image:height", content: String(OG_SIZE.height) },
    { name: "twitter:image", content: url },
    { name: "twitter:image:alt", content: alt },
  ];
}

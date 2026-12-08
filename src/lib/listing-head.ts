import { SITE_URL } from "@/lib/site-url";
import { ogImageMeta } from "./og-meta";

/** `<head>` for a listing page, matching the Next pages' generateMetadata.
 *  `imageAlt` is set for pages that have their own OG card, served at the
 *  page's path plus `/opengraph-image`; others keep the site-wide card. */
export function listingHead(
  title: string,
  description: string,
  path: string,
  imageAlt?: string,
) {
  const url = `${SITE_URL}${path}`;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:url", content: url },
      ...(imageAlt ? ogImageMeta(`${path}/opengraph-image`, imageAlt) : []),
    ],
    links: [{ rel: "canonical", href: url }],
  };
}

export function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

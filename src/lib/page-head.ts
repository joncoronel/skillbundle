import { SITE_URL } from "@/lib/site-url";
import { ogImageMeta } from "./og-meta";

/** A page's static head data: what each page's `metadata` export declares and
 *  `pageHead` turns into its route's `head()`. */
export type PageMeta = {
  title: string;
  description?: string;
  /** Canonical path; with a description, also the Open Graph tags. */
  path?: string;
  /** `noindex, nofollow`, for pages that should never be in search. */
  noindex?: boolean;
};

/** `<head>` for a page from its `metadata`. Pages without their own OG card
 *  keep the site-wide one the root route sets. */
export function pageHead(m: PageMeta) {
  const head =
    m.path && m.description
      ? listingHead(m.title, m.description, m.path)
      : {
          meta: [
            { title: m.title },
            ...(m.description
              ? [{ name: "description", content: m.description }]
              : []),
          ] as Record<string, string>[],
          links: [] as { rel: string; href: string }[],
        };
  if (m.noindex)
    head.meta.push({ name: "robots", content: "noindex, nofollow" });
  return head;
}

/** `<head>` for a listing page. `imageAlt` is set for pages that have their own
 *  OG card, served at the page's path plus `/opengraph-image`; others keep the
 *  site-wide card. */
export function listingHead(
  title: string,
  description: string,
  path: string,
  imageAlt?: string,
  /** `robotsMeta` (src/lib/search-engines.ts), for pages search engines may not list. */
  robots: { name: string; content: string }[] = [],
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
      ...robots,
    ],
    links: [{ rel: "canonical", href: url }],
  };
}

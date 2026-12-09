import { SITE_URL } from "@/lib/site-url";

/**
 * A page's static head data: what each page's `metadata` export declares and
 * `headFromMetadata` turns into its route's `head()`. The shape follows
 * Next's `Metadata` (the pages were written against it), narrowed to the
 * fields used here, so a field the converter would ignore is a type error
 * rather than a silent omission.
 */
export type Metadata = {
  /** A string, or `{ absolute }` for a title used verbatim. */
  title?: string | { absolute: string };
  description?: string;
  robots?: string | { index?: boolean; follow?: boolean };
  alternates?: { canonical?: string | URL };
  openGraph?: {
    type?: string;
    url?: string | URL;
    title?: string;
    description?: string;
    images?: OgImage | OgImage[];
  };
};

type OgImage = string | { url: string | URL; alt?: string };

/**
 * Turns a page's `metadata` into a TanStack Router `head()` result: title,
 * description, robots, canonical and Open Graph tags. Relative URLs are made
 * absolute against SITE_URL.
 */
export function headFromMetadata(m: Metadata) {
  const meta: Record<string, string>[] = [];
  const links: { rel: string; href: string }[] = [];
  const abs = (u: string | URL) =>
    typeof u === "string" && u.startsWith("/") ? `${SITE_URL}${u}` : String(u);

  const title =
    typeof m.title === "string"
      ? m.title
      : m.title && "absolute" in m.title
        ? m.title.absolute
        : undefined;
  if (title) meta.push({ title });
  if (m.description) meta.push({ name: "description", content: m.description });

  if (m.robots) {
    const r = m.robots;
    const content =
      typeof r === "string"
        ? r
        : [
            r.index === false ? "noindex" : "index",
            r.follow === false ? "nofollow" : "follow",
          ].join(", ");
    meta.push({ name: "robots", content });
  }

  const canonical = m.alternates?.canonical;
  if (typeof canonical === "string" || canonical instanceof URL) {
    links.push({ rel: "canonical", href: abs(canonical) });
  }

  const og = m.openGraph;
  if (og) {
    if (og.type) meta.push({ property: "og:type", content: og.type });
    if (og.url) meta.push({ property: "og:url", content: abs(og.url) });
    const ogTitle = og.title ?? title;
    if (ogTitle) meta.push({ property: "og:title", content: ogTitle });
    const ogDesc = og.description ?? m.description ?? undefined;
    if (ogDesc) meta.push({ property: "og:description", content: ogDesc });
    const images = Array.isArray(og.images)
      ? og.images
      : og.images
        ? [og.images]
        : [];
    for (const img of images) {
      const url = typeof img === "string" ? img : img.url;
      meta.push({ property: "og:image", content: abs(url) });
      if (typeof img !== "string" && img.alt)
        meta.push({ property: "og:image:alt", content: img.alt });
    }
  }

  return { meta, links };
}

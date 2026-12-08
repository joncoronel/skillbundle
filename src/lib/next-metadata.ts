import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site-url";

/**
 * Turns a Next page's static `metadata` export into a TanStack Router
 * `head()` result, so ported pages keep their exact titles, descriptions,
 * robots rules, canonicals and Open Graph tags without retyping them.
 *
 * Covers only the fields this app's static pages use: title (string or
 * `{ absolute }`), description, robots, alternates.canonical and openGraph
 * (type, url, title, description, images). Relative URLs are made absolute
 * against SITE_URL, as Next's metadataBase does in app/layout.tsx.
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

  const og = m.openGraph as
    | {
        type?: string;
        url?: string | URL;
        title?: string;
        description?: string;
        images?: unknown;
      }
    | undefined;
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
    for (const img of images as (
      string | { url: string | URL; alt?: string }
    )[]) {
      const url = typeof img === "string" ? img : img.url;
      meta.push({ property: "og:image", content: abs(url) });
      if (typeof img !== "string" && img.alt)
        meta.push({ property: "og:image:alt", content: img.alt });
    }
  }

  return { meta, links };
}

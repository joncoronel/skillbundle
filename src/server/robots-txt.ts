import type { MetadataRoute } from "next";
import robots from "~/server/robots";

/**
 * robots.txt from the Next app's own `robots()` (src/server/robots.ts, where every
 * rule and its measurements live), written out as Next writes it
 * (`resolveRobots` in next/dist/build/webpack/loaders/metadata/
 * resolve-route-data.js).
 *
 * One addition: `/_serverFn/`, TanStack Start's data calls, joins every
 * group that has a disallow list. They are what `?_rsc=` was on Next: a
 * page's data fetched ahead for a link (on hover here), never a page itself.
 * A crawler rendering a page doesn't need them, since a full page load
 * carries its data in the HTML. Next's `/*_rsc=` rule stays too: Google keeps
 * old URLs in its queue for a while after the switch.
 */
export function robotsTxt(): string {
  const data = robots();
  const rules = (Array.isArray(data.rules) ? data.rules : [data.rules]).map(
    (rule): MetadataRoute.Robots["rules"] & object =>
      Array.isArray(rule.disallow)
        ? { ...rule, disallow: [...rule.disallow, "/_serverFn/"] }
        : rule,
  );
  const list = <T>(v: T | T[] | undefined): T[] =>
    v === undefined ? [] : Array.isArray(v) ? v : [v];

  let out = "";
  for (const rule of rules as Exclude<
    MetadataRoute.Robots["rules"],
    unknown[]
  >[]) {
    for (const agent of list(rule.userAgent ?? "*"))
      out += `User-Agent: ${agent}\n`;
    for (const path of list(rule.allow)) out += `Allow: ${path}\n`;
    for (const path of list(rule.disallow)) out += `Disallow: ${path}\n`;
    if (rule.crawlDelay) out += `Crawl-delay: ${rule.crawlDelay}\n`;
    out += "\n";
  }
  if (data.host) out += `Host: ${data.host}\n`;
  for (const url of list(data.sitemap)) out += `Sitemap: ${url}\n`;
  return out;
}

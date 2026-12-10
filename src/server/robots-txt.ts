import robots from "@/server/robots";

/**
 * robots.txt from `robots()` (src/server/robots.ts, where every rule and its
 * measurements live), in the same layout Next wrote it, so the file did not
 * change when the app left Next.
 */
export function robotsTxt(): string {
  const { rules, sitemap } = robots();
  let out = "";
  for (const rule of rules) {
    for (const agent of rule.userAgent) out += `User-Agent: ${agent}\n`;
    for (const path of rule.allow ?? []) out += `Allow: ${path}\n`;
    for (const path of rule.disallow) out += `Disallow: ${path}\n`;
    if (rule.crawlDelay) out += `Crawl-delay: ${rule.crawlDelay}\n`;
    out += "\n";
  }
  out += `Sitemap: ${sitemap}\n`;
  return out;
}

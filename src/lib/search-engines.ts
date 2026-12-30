/**
 * A skill needs this many installs before search engines may list its page. The sitemap
 * holds the same skills (src/lib/sitemap-files.ts), so the two can't disagree. Repo,
 * publisher and site pages are listed when they have one such skill.
 *
 * Why (Dec 2026): most skill pages repeat a file someone else wrote. Between Oct 6 and 11
 * the catalog went from about 17,500 skills to 56,000. Google stopped showing the site
 * around Oct 22, and by December it had read 17,800 pages and left them out. Its spam
 * policies ask sites to keep pages like that out of search. 5,000 leaves about 5,400
 * skills and 6,500 pages.
 *
 * Hidden pages stay on the site, in our own search, and in links. They say `follow`, and
 * robots.txt must keep allowing them: a crawler that can't read a page can't see this.
 */
export const LISTED_MIN_INSTALLS = 5000;

/** `installs` is the most any skill on the page has. */
export function robotsMeta(installs: number | null | undefined) {
  return (installs ?? 0) >= LISTED_MIN_INSTALLS
    ? []
    : [{ name: "robots", content: "noindex, follow" }];
}

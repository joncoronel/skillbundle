import type { Metadata } from "~/lib/page-metadata";
import { SITE_OG_IMAGE } from "@/lib/og/theme";

// The home page's <head> (src/routes/_main/index.tsx renders the page).

// The `<title>` leads with what people type, not with the brand. Nobody
// searches "SkillBundle" yet, and the competing directories that DO rank for
// this category all put the category term first — "8,021+ AI Agent Skills for
// Claude Code, Codex & Cursor | Get Claude Skills", "Claude Skills Directory —
// Browse 23,600+ Claude Code Skills" (sampled Sep 2026). Naming the three
// agents matters more than it looks: "Claude Code", "Cursor" and "Codex" are
// the terms with volume, while "AI coding skills" — what this said before — is
// a phrase the ecosystem does not actually use.
//
// "Directory" is in for the same reason: it is the noun every competitor that
// ranks for this category uses, and it is accurate. Do not expect it to win
// the head term on its own — at ~11 clicks a quarter this site has no
// authority to beat eight established directories with a title tag. It is here
// because it is free and true, not because it is a lever.
//
// NO brand suffix, unlike every other page. "Agent Skills Directory for Claude
// Code, Cursor and Codex | SkillBundle" is 70 characters and Google truncates
// around 60, so the brand was going to be cut anyway. Dropping it deliberately
// is the same rule `skillPageTitle` applies (lib/seo.ts): lose the brand, keep
// the words a query contains. Google also synthesises a site name for home
// pages from the `WebSite` node, which lib/structured-data.ts now emits.
//
// Deliberately NO install count in the title, unlike those competitors. It
// would be the strongest single addition (a number is what makes a directory
// look worth opening) but it has to be TRUE on a page that is cached for a day
// and purged by tag, so a stale figure would sit in the SERP for as long as
// the cached page lives. Worth doing properly off the same data the popular
// list already loads; not worth hardcoding.
//
// This is the site's one shot at the head term. Every other page targets the
// long tail by construction, so if this title is wrong nothing else compensates.
const HOME_TITLE = "Agent Skills Directory for Claude Code, Cursor and Codex";
const HOME_DESCRIPTION =
  "Search, filter, and compare agent skills for Claude Code, Cursor, and Codex. Save the ones you use to a bundle and get told when they change.";

export const metadata: Metadata = {
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    type: "website",
    url: "/",
    // The site card, named explicitly. It also feeds the Twitter card, which
    // falls back to og:image.
    images: [SITE_OG_IMAGE],
  },
};

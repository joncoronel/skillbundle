import type { Metadata } from "~/lib/page-metadata";
import { CATEGORIES_PATH } from "@/lib/skill-urls";

/**
 * The category hub's <head> (src/routes/_main/skills/index.tsx renders the
 * page): one link to each of the 28 category pages.
 *
 * Its job is structural before it is editorial. The catalog had no tier
 * between the home page and ~16k skill pages, so link equity had nowhere to
 * flow and 13,556 URLs sat "Discovered - currently not indexed" (TODO.md,
 * "Search: the indexing gap"). This is that tier: linked from the footer and
 * from every category breadcrumb, linking down to 28 pages that each link to
 * 60 skills.
 */

const TITLE = "Browse agent skills by category | SkillBundle";
const DESCRIPTION =
  "Every category of agent skill for Claude Code, Cursor and Codex: frontend, testing, security, databases, docs and 23 more. Ranked by installs.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: CATEGORIES_PATH },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    type: "website",
    url: CATEGORIES_PATH,
  },
};

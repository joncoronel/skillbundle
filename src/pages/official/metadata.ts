import type { Metadata } from "~/lib/page-metadata";

// The /official page's <head> (src/routes/_main/official.tsx renders the page).
export const metadata: Metadata = {
  title: "Official skills | SkillBundle",
  description:
    "First-party skills curated by the makers: companies and orgs publishing skills for the technology they build.",
  alternates: { canonical: "/official" },
  openGraph: { type: "website", url: "/official" },
};

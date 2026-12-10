import "@tanstack/react-start/server-only";
import { fetchQuery } from "~/lib/convex-server";
import { api } from "@/convex/_generated/api";

// Shared loader for the two source-directory routes — the GitHub repo page
// (`/[org]/[repo]`) and the well-known source page (`/site/[source]`). Both
// list the same thing: every non-delisted skill published by one `source`,
// install-sorted, with the total. GitHub (`owner/repo`) and well-known
// (`domain.tld`) sources live in disjoint string namespaces, so the one loader
// serves both.
//
// Not cached here: it runs inside the listing's server function
// (src/server/listings.ts), and the page and that call are cached whole under
// the "skill-sync" tag (`listingCacheHeaders`), so they clear on the daily
// syncSkills ping and on addSkillManually — otherwise a newly-added skill would
// be missing from its directory (or the source 404) for up to a day even though
// the detail page already renders.
export async function loadSourceSkills(source: string) {
  const skills = await fetchQuery(api.skills.listBySource, { source });
  const visible = skills
    .filter((s) => !s.isDelisted)
    .sort((a, b) => b.installs - a.installs);
  return {
    skills: visible,
    totalInstalls: visible.reduce((sum, s) => sum + s.installs, 0),
  };
}

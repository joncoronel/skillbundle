import "@tanstack/react-start/server-only";
import { database } from "@/server/d1/bindings";
import { listSourceSkills } from "@/server/d1/catalog";

// Shared loader for the two source-directory routes — the GitHub repo page
// (`/[org]/[repo]`) and the well-known source page (`/site/[source]`). Both
// list the same thing: every non-delisted skill published by one `source`,
// install-sorted, with the total. GitHub (`owner/repo`) and well-known
// (`domain.tld`) sources live in disjoint string namespaces, so the one loader
// serves both.
//
// Not cached here: it runs inside the listing's server function
// (src/server/listings.ts), and the page and that call are cached whole under
// the "skill-sync" tag (`listingCacheHeaders`), so they clear after the daily sync.
export async function loadSourceSkills(source: string) {
  const skills = await listSourceSkills(database(), source);
  return {
    skills,
    totalInstalls: skills.reduce((sum, s) => sum + s.installs, 0),
  };
}

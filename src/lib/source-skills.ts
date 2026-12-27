import "@tanstack/react-start/server-only";
import type { FunctionReturnType } from "convex/server";
import { fetchQuery, type FieldsExist } from "@/lib/convex-server";
import { api } from "@convex/_generated/api";
import { USE_D1 } from "@/lib/backend";
import type { OrgListing, SkillListRow } from "@/lib/catalog-types";
import { database } from "@/server/d1/bindings";
import { getOrgRepos, listSourceSkills } from "@/server/d1/catalog";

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
  const skills = USE_D1
    ? await listSourceSkills(database(), source)
    : await listFromConvex(source);
  return {
    skills,
    totalInstalls: skills.reduce((sum, s) => sum + s.installs, 0),
  };
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _RowFieldsExist = FieldsExist<
  SkillListRow,
  FunctionReturnType<typeof api.skills.listBySource>[number]
>;

async function listFromConvex(source: string): Promise<SkillListRow[]> {
  const skills = await fetchQuery(api.skills.listBySource, { source });
  return skills
    .filter((s) => !s.isDelisted)
    .sort((a, b) => b.installs - a.installs);
}

/** An org's repos, for its page and its share image. */
export async function loadOrgRepos(org: string): Promise<OrgListing> {
  return USE_D1
    ? getOrgRepos(database(), org)
    : fetchQuery(api.skills.listRepoAggregatesByOrg, { org });
}

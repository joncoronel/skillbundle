import "@tanstack/react-start/server-only";
import { fetchQuery } from "@/lib/convex-server";
import { api } from "@convex/_generated/api";
import { USE_D1 } from "@/lib/backend";
import { isGitHubSource } from "@/lib/skill-urls";
import type { WellKnownIndexes } from "@/lib/install-commands";
import { database } from "@/server/d1/bindings";
import { getWellKnownIndexes } from "@/server/d1/catalog";

/**
 * Which skills a well-known source's index advertises, and where that index
 * lives, for the site pages that build install commands. See convex/wellKnown.ts
 * for what fills the table and why the answer can't be derived from the domain.
 *
 * Returns an empty map for GitHub sources without asking the database — ~98% of the
 * catalog is GitHub, and the builders ignore the map for those anyway, so a
 * round trip there would buy nothing. Callers can hand this any source rather
 * than branching first.
 *
 * Not cached on its own: it runs inside the listing and skill-page server
 * functions (src/server/listings.ts, src/server/skill-page.ts), and the
 * cached page carries the answer. The underlying table only changes weekly.
 */
export async function loadWellKnownIndexes(
  source: string,
): Promise<WellKnownIndexes> {
  if (isGitHubSource(source)) return {};
  if (USE_D1) return getWellKnownIndexes(database(), [source]);
  return await fetchQuery(api.wellKnown.wellKnownSkillNames, {
    sources: [source],
  });
}

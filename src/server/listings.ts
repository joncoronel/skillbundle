import { createServerFn } from "@tanstack/react-start";
import { setResponseHeaders } from "@tanstack/react-start/server";
import { fetchQuery } from "~/lib/convex-server";
import { api } from "@/convex/_generated/api";
import { loadSourceSkills } from "~/lib/source-skills";
import { loadWellKnownIndexes } from "~/lib/well-known-index";
import { isGitHubSource } from "~/lib/skill-urls";
import { listingCacheHeaders } from "./cache-headers";

/**
 * The listing pages' server data, one GET call each, cached like the page
 * itself (see listingCacheHeaders): on a hard load it runs in the render, on
 * a client navigation the browser fetches it and Workers Cache serves it.
 *
 * Headers are set only once the data is in. A server function that throws
 * still answers 200 (the error is in the body), so headers set before a
 * failed Convex read would cache that error for a day.
 */

function text(input: unknown, max = 300): string {
  if (typeof input !== "string" || input.length === 0 || input.length > max)
    throw new Error("invalid input");
  return input;
}

/** `/[org]`: the org's repos with skill and install totals. */
export const getOrgListing = createServerFn({ method: "GET" })
  .validator((org: string) => text(org, 100))
  .handler(async ({ data: org }) => {
    const listing = await fetchQuery(api.skills.listRepoAggregatesByOrg, {
      org,
    });
    setResponseHeaders(new Headers(listingCacheHeaders()));
    return listing;
  });

/** `/[org]/[repo]` and `/site/[source]`: the source's live skills, most
 *  installed first. A well-known site also needs its skills-index probe
 *  result for the install command; GitHub sources don't. */
export const getSourceListing = createServerFn({ method: "GET" })
  .validator((source: string) => text(source))
  .handler(async ({ data: source }) => {
    const [listing, wellKnown] = await Promise.all([
      loadSourceSkills(source),
      isGitHubSource(source)
        ? Promise.resolve({})
        : loadWellKnownIndexes(source),
    ]);
    setResponseHeaders(new Headers(listingCacheHeaders()));
    return { ...listing, wellKnown };
  });

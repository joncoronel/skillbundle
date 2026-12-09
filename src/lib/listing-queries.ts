import { queryOptions } from "@tanstack/react-query";
import { getOrgListing, getSourceListing } from "../server/listings";

/** The listing pages' data as React Query entries, so a hard load hands it to
 *  the browser and a listing seen recently reopens with no wait. */

export function orgListingQuery(org: string) {
  return queryOptions({
    queryKey: ["org-listing", org],
    queryFn: () => getOrgListing({ data: org }),
    staleTime: 5 * 60_000,
  });
}

export function sourceListingQuery(source: string) {
  return queryOptions({
    queryKey: ["source-listing", source],
    queryFn: () => getSourceListing({ data: source }),
    staleTime: 5 * 60_000,
  });
}

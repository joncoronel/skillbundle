import { queryOptions } from "@tanstack/react-query";
import { getSkillPage } from "../server/skill-page";
import { getRepoStars } from "../server/repo-stars";

/**
 * The skill page's server data as a React Query entry, so the layout
 * (masthead, tab strip) and the Overview body share one fetch, a hard load
 * hands it to the browser without refetching, and a page seen recently in
 * this session reopens with no wait.
 */
export function skillPageQuery(source: string, skillId: string) {
  return queryOptions({
    queryKey: ["skill-page", source, skillId],
    queryFn: () => getSkillPage({ data: { source, skillId } }),
    // The data changes a few times a week at most, and the live parts
    // (installs, rank) don't come from here.
    staleTime: 5 * 60_000,
  });
}

/**
 * A repo's star count, fetched in the browser after the page so a failed
 * GitHub call is never cached into the page. See src/server/repo-stars.ts.
 */
export function repoStarsQuery(source: string) {
  return queryOptions({
    queryKey: ["repo-stars", source],
    queryFn: () => getRepoStars({ data: source }),
    staleTime: 60 * 60_000,
  });
}

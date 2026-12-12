import { queryOptions } from "@tanstack/react-query";
import { getSkillDocument, getSkillPage } from "../server/skill-page";

/**
 * The skill page's server data as a React Query entry, so the layout
 * (masthead, tab strip) and every tab share one fetch, a hard load hands it
 * to the browser without refetching, and a page seen recently in this
 * session reopens with no wait.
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
 * The SKILL.md's highlighted code blocks, which only the Overview shows
 * (`getSkillDocument` in src/server/skill-page.ts says why it is its own
 * call). Same freshness as the page data.
 */
export function skillDocumentQuery(source: string, skillId: string) {
  return queryOptions({
    queryKey: ["skill-document", source, skillId],
    queryFn: () => getSkillDocument({ data: { source, skillId } }),
    staleTime: 5 * 60_000,
  });
}

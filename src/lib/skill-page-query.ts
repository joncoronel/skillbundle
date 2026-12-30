import { queryOptions } from "@tanstack/react-query";
import { getSkillPage } from "../server/skill-page";

/** A skill page's data. In React Query, so a hard load hands it to the browser and a page
 *  seen a moment ago reopens at once. */
export function skillPageQuery(source: string, skillId: string) {
  return queryOptions({
    queryKey: ["skill-page", source, skillId],
    queryFn: () => getSkillPage({ data: { source, skillId } }),
    // The data changes a few times a week at most, and the live parts
    // (installs, rank) don't come from here.
    staleTime: 5 * 60_000,
  });
}

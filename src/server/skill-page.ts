import { createServerFn } from "@tanstack/react-start";
import { setResponseHeaders } from "@tanstack/react-start/server";
import { loadAudits, loadSkill, loadSkillRelations } from "@/lib/skill-cache";
import { skillPageTag } from "@/lib/cache-tags";
import { isSafeSkillRef } from "@/lib/install-commands";
import { highlightMarkdownHast } from "./highlight-hast";
import { skillPageCacheHeaders } from "./cache-headers";

/**
 * Everything a skill page renders from the server, in one call.
 *
 * On a hard load it runs inside the page render. On a client navigation the
 * browser calls it over HTTP as a GET, and that response carries the same
 * cache headers and tag as the page, so Workers Cache serves both and one
 * purge clears both. That is the stand-in for Next's cached RSC payload.
 *
 * Not here, because they would be cached as long as the page:
 * - install counts, rank and the sparkline, which change daily and load live
 *   in the browser (hooks/use-live-insights.ts), as they do on Next;
 * - GitHub stars, whose failures need a shorter life than a week
 *   (src/server/repo-stars.ts).
 */
export const getSkillPage = createServerFn({ method: "GET" })
  .validator((input: { source: string; skillId: string }) => {
    if (typeof input?.source !== "string" || typeof input?.skillId !== "string")
      throw new Error("invalid input");
    return { source: input.source, skillId: input.skillId };
  })
  .handler(async ({ data: { source, skillId } }) => {
    if (!isSafeSkillRef(source, skillId)) return null;

    const [skill, audits, relations] = await Promise.all([
      loadSkill(source, skillId),
      loadAudits(source, skillId),
      loadSkillRelations(source, skillId),
    ]);

    setResponseHeaders(
      new Headers(skillPageCacheHeaders(skillPageTag(source, skillId))),
    );
    if (!skill) return null;

    const preHighlighted = skill.content
      ? await highlightMarkdownHast(skill.content)
      : undefined;

    return { skill, audits, relations, preHighlighted };
  });

export type SkillPageData = NonNullable<
  Awaited<ReturnType<typeof getSkillPage>>
>;

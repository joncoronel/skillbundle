import { createServerFn } from "@tanstack/react-start";
import { setResponseHeaders } from "@tanstack/react-start/server";
import { loadAudits, loadSkill, loadSkillRelations } from "@/lib/skill-cache";
import { skillPageTag } from "@/lib/cache-tags";
import { isSafeSkillRef } from "@/lib/install-commands";
import { loadWellKnownIndexes } from "@/lib/well-known-index";
import { highlightMarkdownHast } from "./highlight-hast";
import { loadStars } from "./github-stars";
import { skillPageCacheHeaders } from "./cache-headers";

/**
 * Everything a skill page renders from the server, in one call.
 *
 * On a hard load it runs inside the page render. On a client navigation the
 * browser calls it over HTTP as a GET, and that response carries the same
 * cache headers and tag as the page, so Workers Cache serves both and one
 * purge clears both.
 *
 * Install counts, rank and the sparkline are not here: they load live in the
 * browser (src/hooks/use-live-insights.ts).
 *
 * `wellKnown` is the site's skills-index probe result, which decides whether a
 * well-known skill's Overview can show an install command (convex/wellKnown.ts
 * explains why it can't be derived). Empty for GitHub sources. It lives as
 * long as the page (a week); the probe runs weekly, so that is fresh enough.
 *
 * `starsFailed` tells the route to cache the page for an hour rather than a
 * week, so a failed GitHub call is retried soon (see cache-headers.ts). It is
 * returned rather than only set here because the page's own headers come from
 * the route's `headers()`, not from this call.
 */
export const getSkillPage = createServerFn({ method: "GET" })
  .validator((input: { source: string; skillId: string }) => {
    if (typeof input?.source !== "string" || typeof input?.skillId !== "string")
      throw new Error("invalid input");
    return { source: input.source, skillId: input.skillId };
  })
  .handler(async ({ data: { source, skillId } }) => {
    if (!isSafeSkillRef(source, skillId)) return null;

    const [skill, audits, relations, starsResult, wellKnown] =
      await Promise.all([
        loadSkill(source, skillId),
        loadAudits(source, skillId),
        loadSkillRelations(source, skillId),
        loadStars(source),
        loadWellKnownIndexes(source),
      ]);
    const starsFailed = starsResult === "failed";
    const preHighlighted = skill?.content
      ? await highlightMarkdownHast(skill.content)
      : undefined;

    // Only once everything is in: a server function that throws still
    // answers 200 (the error is in the body), so headers set earlier would
    // cache the error for a week. A missing skill (null) is cached, as a 404.
    setResponseHeaders(
      new Headers(
        skillPageCacheHeaders(skillPageTag(source, skillId), {
          short: starsFailed,
        }),
      ),
    );
    if (!skill) return null;

    return {
      skill,
      audits,
      relations,
      stars: starsFailed ? null : starsResult,
      starsFailed,
      wellKnown,
      preHighlighted,
    };
  });

export type SkillPageData = NonNullable<
  Awaited<ReturnType<typeof getSkillPage>>
>;

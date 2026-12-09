import { createServerFn } from "@tanstack/react-start";
import { setResponseHeaders } from "@tanstack/react-start/server";
import { loadAudits, loadSkill, loadSkillRelations } from "@/lib/skill-cache";
import { skillPageTag } from "@/lib/cache-tags";
import { isSafeSkillRef } from "@/lib/install-commands";
import { loadWellKnownIndexes } from "@/lib/well-known-index";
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
 * Install counts, rank and the sparkline are not here: they load live in the
 * browser (hooks/use-live-insights.ts), as they do on Next.
 *
 * `wellKnown` is the site's skills-index probe result, which decides whether a
 * well-known skill's Overview can show an install command (convex/wellKnown.ts
 * explains why it can't be derived). Empty for GitHub sources. On Next it had
 * its own "days" lifetime under the catalog-wide skill-sync tag; here it lives
 * as long as the page (a week). The probe runs weekly, so that is no worse.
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

/**
 * GitHub star count for the repo behind a skill, fetched only for skills
 * someone views (as part of the page, which Workers Cache then keeps for a
 * week). Set GITHUB_TOKEN to lift GitHub's 60/hr unauthenticated limit to
 * 5000/hr.
 *
 * `null` means no repo (a well-known source), which is permanent; `"failed"`
 * means GitHub didn't answer (rate limit, 5xx, network), which the page
 * caches only for an hour so the stars come back soon. `isSafeSkillRef` above
 * rejects dot segments, which encodeURIComponent would leave alone, so the
 * request can't climb out of `/repos/`.
 */
async function loadStars(source: string): Promise<number | null | "failed"> {
  if (!source.includes("/")) return null;
  try {
    const path = source.split("/").map(encodeURIComponent).join("/");
    const res = await fetch(`https://api.github.com/repos/${path}`, {
      headers: {
        Accept: "application/vnd.github+json",
        // GitHub rejects requests without one; Next's fetch sent its own.
        "User-Agent": "skillbundle",
        ...(process.env.GITHUB_TOKEN
          ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
          : {}),
      },
    });
    if (!res.ok) return "failed";
    const data = (await res.json()) as { stargazers_count?: unknown };
    return typeof data.stargazers_count === "number"
      ? data.stargazers_count
      : "failed";
  } catch {
    return "failed";
  }
}

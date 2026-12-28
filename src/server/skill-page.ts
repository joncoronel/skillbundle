import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeaders } from "@tanstack/react-start/server";
import { loadSkillRelations } from "@/lib/skill-cache";
import { skillPageTag } from "@/lib/cache-tags";
import { SERVER_FN_PATH } from "@/lib/server-fn-path";
import { isSafeSkillRef } from "@/lib/install-commands";
import { loadWellKnownIndexes } from "@/lib/well-known-index";
import { database } from "./d1/bindings";
import { getAudits, getSkill } from "./d1/catalog";
import { highlightMarkdownHtml } from "./highlight-html";
import { loadStars } from "./github-stars";
import { skillPageCacheHeaders } from "./cache-headers";

/** Looser than `skillRef` in ./input.ts on purpose: an address that is too long has to
 *  come out as a missing skill, a 404, and not as an error. */
function validateSkillRef(input: { source: string; skillId: string }) {
  if (typeof input?.source !== "string" || typeof input?.skillId !== "string")
    throw new Error("invalid input");
  return { source: input.source, skillId: input.skillId };
}

/**
 * Everything a skill page renders from the server, in one call.
 *
 * On a hard load it runs inside the page render. On a client navigation the
 * browser calls it over HTTP as a GET, and that response carries the same
 * cache headers and tag as the page, so Workers Cache serves both and one
 * purge clears both.
 *
 * Install counts, rank and the sparkline are not here: they load live in the
 * browser (src/hooks/use-live-insights.ts). Neither is the highlighted
 * SKILL.md, which only the Overview shows: `getSkillDocument` below.
 *
 * `wellKnown` is the site's skills-index probe result, which decides whether a
 * well-known skill's Overview can show an install command (shared/wellKnownProbe.ts
 * explains why it can't be derived). Empty for GitHub sources. It lives as
 * long as the page (a week); the probe runs weekly, so that is fresh enough.
 *
 * `starsFailed` tells the route to cache the page for an hour rather than a
 * week, so a failed GitHub call is retried soon (see cache-headers.ts). It is
 * returned rather than only set here because the page's own headers come from
 * the route's `headers()`, not from this call.
 */
export const getSkillPage = createServerFn({ method: "GET" })
  .validator(validateSkillRef)
  .handler(async ({ data: { source, skillId } }) => {
    if (!isSafeSkillRef(source, skillId)) return null;

    const db = database();
    const [skill, audits, relations, starsResult, wellKnown] =
      await Promise.all([
        // Its `installs` is what the HTML and the meta description show before the live
        // count loads.
        getSkill(db, source, skillId),
        getAudits(db, source, skillId),
        loadSkillRelations(source, skillId),
        loadStars(source),
        loadWellKnownIndexes(source),
      ]);
    const starsFailed = starsResult === "failed";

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
    };
  });

export type SkillPageData = NonNullable<
  Awaited<ReturnType<typeof getSkillPage>>
>;

/**
 * The SKILL.md's code blocks, highlighted, for the Overview only.
 *
 * Split from `getSkillPage` in Dec 2026. Every tab shares that call, so each
 * tab's page (`/history`, `/stats`, `/security`, `/copies`), built on its own
 * when first requested, highlighted a document it never shows. Crawlers
 * request every tab, so a skill was highlighted up to five times. The Next.js
 * app highlighted on the Overview only, in its own `'use cache'` function;
 * this restores that.
 *
 * It reads the skill row itself, so an uncached Overview render reads it
 * twice (here and in `getSkillPage`): one extra read, only for the
 * Overview, against highlighting on every tab before.
 *
 * Cached like the page (same headers, same tag, so a purge clears it too),
 * but only when it answers its own HTTP request on a client navigation.
 * During a page render the route's `headers()` and `getSkillPage` set the
 * page's headers, and a week from here could overwrite the hour that
 * `getSkillPage` asks for when the star count failed.
 */
export const getSkillDocument = createServerFn({ method: "GET" })
  .validator(validateSkillRef)
  .handler(async ({ data: { source, skillId } }) => {
    if (!isSafeSkillRef(source, skillId)) return null;
    const skill = await getSkill(database(), source, skillId);
    const preHighlighted = skill?.content
      ? await highlightMarkdownHtml(skill.content)
      : null;

    if (new URL(getRequest().url).pathname.startsWith(SERVER_FN_PATH)) {
      setResponseHeaders(
        new Headers(skillPageCacheHeaders(skillPageTag(source, skillId))),
      );
    }
    return preHighlighted;
  });

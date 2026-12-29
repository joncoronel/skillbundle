import type { QueryClient } from "@tanstack/react-query";
import { useSuspenseQuery } from "@tanstack/react-query";
import { notFound } from "@tanstack/react-router";
import { SkillPage } from "@/components/skill-page";
import { skillPageTag } from "@/lib/cache-tags";
import { skillPageDescription, skillPageTitle } from "@/lib/seo";
import { skillHref } from "@/lib/skill-urls";
import { SITE_URL } from "@/lib/site-url";
import { skillPageCacheHeaders } from "../server/cache-headers";
import { ogImageMeta } from "./og-meta";
import { skillDocumentQuery, skillPageQuery } from "./skill-page-query";

/**
 * What a skill's two addresses share:
 *
 *   /$org/$repo/$skillId      a GitHub skill, source "org/repo"
 *   /site/$source/$skillId    a website's skill, source "example.com"
 *
 * The route files only turn their params into a `SkillRef`.
 */

export type SkillRef = { source: string; skillId: string };

/** The page's data and its highlighted file, together. No such skill is a 404. */
export async function loadSkill(qc: QueryClient, ref: SkillRef) {
  const [data] = await Promise.all([
    qc.ensureQueryData(skillPageQuery(ref.source, ref.skillId)),
    qc.ensureQueryData(skillDocumentQuery(ref.source, ref.skillId)),
  ]);
  if (!data) throw notFound();
  const { name, installs, description, isGitHubOnly } = data.skill;
  return {
    name,
    installs,
    description,
    isGitHubOnly,
    starsFailed: data.starsFailed,
  };
}

type Loaded = Awaited<ReturnType<typeof loadSkill>>;

/** A week, or an hour when the star count failed (src/server/cache-headers.ts). */
export function skillHeaders(ref: SkillRef, loaded: Loaded | undefined) {
  return skillPageCacheHeaders(skillPageTag(ref.source, ref.skillId), {
    short: loaded?.starsFailed ?? false,
  });
}

export function skillHead(ref: SkillRef, loaded: Loaded | undefined) {
  if (!loaded) return {};
  const { name, installs, description: about, isGitHubOnly } = loaded;
  const title = skillPageTitle(name, ref.source);
  const description = skillPageDescription(name, ref.source, installs, about);
  const url = `${SITE_URL}${skillHref(ref.source, ref.skillId)}`;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "article" },
      { property: "og:url", content: url },
      ...ogImageMeta(
        `${skillHref(ref.source, ref.skillId)}/opengraph-image`,
        "Skill on Skillpeep",
      ),
      ...(isGitHubOnly ? [{ name: "robots", content: "noindex, follow" }] : []),
    ],
    links: [{ rel: "canonical", href: url }],
  };
}

export function SkillView({ source, skillId }: SkillRef) {
  const { data } = useSuspenseQuery(skillPageQuery(source, skillId));
  const { data: file } = useSuspenseQuery(skillDocumentQuery(source, skillId));
  // Never null here: the loader already turned that into a 404.
  if (!data) return null;
  return (
    <SkillPage
      // A new skill starts afresh: folded, on its newest version.
      key={`${source}/${skillId}`}
      source={source}
      skillId={skillId}
      data={data}
      highlighted={file ?? undefined}
    />
  );
}

import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { GithubIcon } from "@hugeicons/core-free-icons";
import {
  LAYOUT_VARS,
  SkillDetailBodyView,
  SkillDetailPageLoading,
} from "@/components/skill-detail-page";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import {
  buildSkillInstallCommand,
  uncoveredReason,
} from "@/lib/install-commands";
import { skillHref } from "@/lib/skill-urls";
import { skillPageDescription, skillPageTitle } from "@/lib/seo";
import { SITE_URL } from "@/lib/site-url";
import { repoStarsQuery, skillPageQuery } from "~/lib/skill-page-query";
import { hastToPreHighlighted } from "~/lib/hast-to-react";

/**
 * The skill Overview (app/(main)/[org]/[repo]/[skillId]/(overview)/page.tsx
 * on Next). The layout's loader already fetched its data.
 */
export const Route = createFileRoute("/_main/$org/$repo/$skillId/")({
  loader: async ({ context, params }) => {
    const source = `${params.org}/${params.repo}`;
    const data = await context.queryClient.ensureQueryData(
      skillPageQuery(source, params.skillId),
    );
    return data
      ? {
          name: data.skill.name,
          installs: data.skill.installs,
          description: data.skill.description,
          isGitHubOnly: data.skill.isGitHubOnly,
        }
      : null;
  },
  head: ({ params, loaderData }) => {
    if (!loaderData) return {};
    const source = `${params.org}/${params.repo}`;
    const title = skillPageTitle(loaderData.name, source);
    const description = skillPageDescription(
      loaderData.name,
      source,
      loaderData.installs,
      loaderData.description,
    );
    const url = `${SITE_URL}${skillHref(source, params.skillId)}`;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "article" },
        { property: "og:url", content: url },
        ...(loaderData.isGitHubOnly
          ? [{ name: "robots", content: "noindex, follow" }]
          : []),
      ],
      links: [{ rel: "canonical", href: url }],
    };
  },
  pendingComponent: SkillDetailPageLoading,
  component: SkillOverview,
});

function SkillOverview() {
  const { org, repo, skillId } = Route.useParams();
  const source = `${org}/${repo}`;
  const { data } = useSuspenseQuery(skillPageQuery(source, skillId));
  // Not awaited: loads after the page so the cached HTML never holds a
  // failed GitHub call. `undefined` draws the star line's skeleton; an error
  // hides the line, as a failure did on Next.
  const starsQuery = useQuery(repoStarsQuery(source));
  const stars = starsQuery.isError ? null : starsQuery.data;
  const preHighlighted = useMemo(
    () => hastToPreHighlighted(data?.preHighlighted),
    [data?.preHighlighted],
  );
  if (!data) return null;

  return (
    <div className="mt-8" style={LAYOUT_VARS}>
      <DataErrorBoundary label="this skill">
        <SkillDetailBodyView
          source={source}
          skillId={skillId}
          installCommand={buildSkillInstallCommand(source, skillId, {})}
          noCommandReason={uncoveredReason(source, {})}
          externalUrl={`https://github.com/${source}`}
          externalIcon={GithubIcon}
          externalLabel={source}
          skill={data.skill}
          audits={data.audits}
          copies={data.relations.copies}
          stars={stars}
          preHighlighted={preHighlighted}
        />
      </DataErrorBoundary>
    </div>
  );
}

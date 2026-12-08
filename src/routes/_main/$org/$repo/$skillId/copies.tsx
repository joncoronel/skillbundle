import { createFileRoute, notFound } from "@tanstack/react-router";
import {
  SkillCopiesLive,
  SkillCopiesSkeleton,
} from "@/components/skill-copies-live";
import { copyCount, hasSkillCopies } from "@/lib/skill-cache";
import { skillPageQuery } from "~/lib/skill-page-query";
import {
  skillTabHead,
  SkillTabBoundary,
  useSkillTabData,
} from "~/lib/skill-tab";

/**
 * The Copies tab (components/skill-copies-tab.tsx on Next). The tab only
 * exists for skills with copies, and the route 404s otherwise, using the same
 * predicate as the tab strip so the two can't disagree.
 */
export const Route = createFileRoute("/_main/$org/$repo/$skillId/copies")({
  loader: async ({ context, params }) => {
    const data = await context.queryClient.ensureQueryData(
      skillPageQuery(`${params.org}/${params.repo}`, params.skillId),
    );
    if (!data || !hasSkillCopies(data.relations.copies)) throw notFound();
    return { name: data.skill.name };
  },
  head: ({ params, loaderData }) => skillTabHead("copies", params, loaderData),
  pendingComponent: SkillCopiesSkeleton,
  component: CopiesTab,
});

function CopiesTab() {
  const params = Route.useParams();
  const { source, data } = useSkillTabData(params);
  return (
    <SkillTabBoundary tab="copies">
      {/* The ranked list and its install counts load in the browser
          (components/skill-copies-live.tsx says why). */}
      <SkillCopiesLive
        source={source}
        skillId={params.skillId}
        rows={1 + copyCount(data.relations.copies)}
      />
    </SkillTabBoundary>
  );
}

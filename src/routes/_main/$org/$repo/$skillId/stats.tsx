import { createFileRoute } from "@tanstack/react-router";
import {
  SkillStatsTabSkeleton,
  SkillStatsTabView,
} from "@/components/skill-stats-tab";
import {
  loadSkillTab,
  skillTabHead,
  SkillTabBoundary,
  useSkillTabData,
} from "~/lib/skill-tab";

export const Route = createFileRoute("/_main/$org/$repo/$skillId/stats")({
  loader: ({ context, params }) => loadSkillTab(context.queryClient, params),
  head: ({ params, loaderData }) => skillTabHead("stats", params, loaderData),
  pendingComponent: SkillStatsTabSkeleton,
  component: StatsTab,
});

function StatsTab() {
  const params = Route.useParams();
  const { source, data } = useSkillTabData(params);
  return (
    <SkillTabBoundary tab="stats">
      <SkillStatsTabView
        source={source}
        skillId={params.skillId}
        isGitHubOnly={data.skill.isGitHubOnly ?? false}
      />
    </SkillTabBoundary>
  );
}

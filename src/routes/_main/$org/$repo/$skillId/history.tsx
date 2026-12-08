import { createFileRoute } from "@tanstack/react-router";
import {
  SkillHistoryTabSkeleton,
  SkillHistoryTabView,
} from "@/components/skill-history-tab";
import {
  loadSkillTab,
  skillTabHead,
  SkillTabBoundary,
  useSkillTabData,
} from "~/lib/skill-tab";

export const Route = createFileRoute("/_main/$org/$repo/$skillId/history")({
  loader: ({ context, params }) => loadSkillTab(context.queryClient, params),
  head: ({ params, loaderData }) => skillTabHead("history", params, loaderData),
  pendingComponent: SkillHistoryTabSkeleton,
  component: HistoryTab,
});

function HistoryTab() {
  const params = Route.useParams();
  const { source, data } = useSkillTabData(params);
  return (
    <SkillTabBoundary tab="history">
      <SkillHistoryTabView
        source={source}
        skillId={params.skillId}
        name={data.skill.name}
        versions={data.relations.versions}
      />
    </SkillTabBoundary>
  );
}

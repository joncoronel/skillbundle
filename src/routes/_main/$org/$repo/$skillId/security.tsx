import { createFileRoute } from "@tanstack/react-router";
import {
  SkillSecurityTabSkeleton,
  SkillSecurityTabView,
} from "@/components/skill-security-tab";
import {
  loadSkillTab,
  skillTabHead,
  SkillTabBoundary,
  useSkillTabData,
} from "~/lib/skill-tab";

export const Route = createFileRoute("/_main/$org/$repo/$skillId/security")({
  loader: ({ context, params }) => loadSkillTab(context.queryClient, params),
  head: ({ params, loaderData }) =>
    skillTabHead("security", params, loaderData),
  pendingComponent: SkillSecurityTabSkeleton,
  component: SecurityTab,
});

function SecurityTab() {
  const params = Route.useParams();
  const { source, data } = useSkillTabData(params);
  return (
    <SkillTabBoundary tab="security">
      <SkillSecurityTabView
        source={source}
        skillId={params.skillId}
        isGitHubOnly={data.skill.isGitHubOnly ?? false}
        audits={data.audits}
      />
    </SkillTabBoundary>
  );
}

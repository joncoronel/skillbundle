import { createFileRoute } from "@tanstack/react-router";
import { SkillSecurityTabSkeleton } from "@/components/skill-security-tab";
import { loadSkillTab, SkillTabBody, skillTabHead } from "@/lib/skill-routes";
import { withPendingScrollReset } from "@/lib/pending-scroll";

type Params = { org: string; repo: string; skillId: string };
const ref = (params: Params) => ({
  source: `${params.org}/${params.repo}`,
  skillId: params.skillId,
});

export const Route = createFileRoute("/_main/$org/$repo/$skillId/security")({
  loader: ({ context, params }) =>
    loadSkillTab(context.queryClient, ref(params), "security"),
  head: ({ params, loaderData }) =>
    skillTabHead("security", ref(params), loaderData),
  pendingComponent: withPendingScrollReset(SkillSecurityTabSkeleton),
  component: Page,
});

function Page() {
  return <SkillTabBody tab="security" skillRef={ref(Route.useParams())} />;
}

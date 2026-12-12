import { createFileRoute } from "@tanstack/react-router";
import { SkillStatsTabSkeleton } from "@/components/skill-stats-tab";
import { loadSkillTab, SkillTabBody, skillTabHead } from "@/lib/skill-routes";
import { withPendingScrollReset } from "@/lib/pending-scroll";

type Params = { org: string; repo: string; skillId: string };
const ref = (params: Params) => ({
  source: `${params.org}/${params.repo}`,
  skillId: params.skillId,
});

export const Route = createFileRoute("/_main/$org/$repo/$skillId/stats")({
  loader: ({ context, params }) =>
    loadSkillTab(context.queryClient, ref(params), "stats"),
  head: ({ params, loaderData }) =>
    skillTabHead("stats", ref(params), loaderData),
  pendingComponent: withPendingScrollReset(SkillStatsTabSkeleton),
  component: Page,
});

function Page() {
  return <SkillTabBody tab="stats" skillRef={ref(Route.useParams())} />;
}

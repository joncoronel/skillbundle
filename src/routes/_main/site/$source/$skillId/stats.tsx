import { createFileRoute } from "@tanstack/react-router";
import { SkillStatsTabSkeleton } from "@/components/skill-stats-tab";
import { loadSkillTab, SkillTabBody, skillTabHead } from "@/lib/skill-routes";
import { withPendingScrollReset } from "@/lib/pending-scroll";

type Params = { source: string; skillId: string };
const ref = (params: Params) => ({
  source: params.source,
  skillId: params.skillId,
});

export const Route = createFileRoute("/_main/site/$source/$skillId/stats")({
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

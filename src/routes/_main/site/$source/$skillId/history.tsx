import { createFileRoute } from "@tanstack/react-router";
import { SkillHistoryTabSkeleton } from "@/components/skill-history-tab";
import { loadSkillTab, SkillTabBody, skillTabHead } from "@/lib/skill-routes";
import { withPendingScrollReset } from "@/lib/pending-scroll";

type Params = { source: string; skillId: string };
const ref = (params: Params) => ({
  source: params.source,
  skillId: params.skillId,
});

export const Route = createFileRoute("/_main/site/$source/$skillId/history")({
  loader: ({ context, params }) =>
    loadSkillTab(context.queryClient, ref(params), "history"),
  head: ({ params, loaderData }) =>
    skillTabHead("history", ref(params), loaderData),
  pendingComponent: withPendingScrollReset(SkillHistoryTabSkeleton),
  component: Page,
});

function Page() {
  return <SkillTabBody tab="history" skillRef={ref(Route.useParams())} />;
}

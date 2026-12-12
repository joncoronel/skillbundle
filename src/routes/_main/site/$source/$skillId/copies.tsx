import { createFileRoute } from "@tanstack/react-router";
import { SkillCopiesSkeleton } from "@/components/skill-copies-live";
import { loadSkillTab, SkillTabBody, skillTabHead } from "@/lib/skill-routes";
import { withPendingScrollReset } from "@/lib/pending-scroll";

type Params = { source: string; skillId: string };
const ref = (params: Params) => ({
  source: params.source,
  skillId: params.skillId,
});

export const Route = createFileRoute("/_main/site/$source/$skillId/copies")({
  loader: ({ context, params }) =>
    loadSkillTab(context.queryClient, ref(params), "copies"),
  head: ({ params, loaderData }) =>
    skillTabHead("copies", ref(params), loaderData),
  pendingComponent: withPendingScrollReset(SkillCopiesSkeleton),
  component: Page,
});

function Page() {
  return <SkillTabBody tab="copies" skillRef={ref(Route.useParams())} />;
}

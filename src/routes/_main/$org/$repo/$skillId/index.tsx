import { createFileRoute } from "@tanstack/react-router";
import { SkillDetailPageLoading } from "@/components/skill-detail-page";
import {
  loadSkillOverview,
  SkillOverview,
  skillOverviewHead,
} from "@/lib/skill-routes";
import { withPendingScrollReset } from "@/lib/pending-scroll";

type Params = { org: string; repo: string; skillId: string };
const ref = (params: Params) => ({
  source: `${params.org}/${params.repo}`,
  skillId: params.skillId,
});

export const Route = createFileRoute("/_main/$org/$repo/$skillId/")({
  loader: ({ context, params }) =>
    loadSkillOverview(context.queryClient, ref(params)),
  head: ({ params, loaderData }) => skillOverviewHead(ref(params), loaderData),
  pendingComponent: withPendingScrollReset(SkillDetailPageLoading),
  component: Page,
});

function Page() {
  return <SkillOverview skillRef={ref(Route.useParams())} />;
}

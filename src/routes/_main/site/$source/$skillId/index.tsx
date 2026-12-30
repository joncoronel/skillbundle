import { createFileRoute } from "@tanstack/react-router";
import { SkillPageSkeleton } from "@/components/skill-page";
import { withPendingScrollReset } from "@/lib/pending-scroll";
import {
  loadSkill,
  skillHead,
  skillHeaders,
  SkillView,
} from "@/lib/skill-routes";

// The page of a skill a website publishes.
type Params = { source: string; skillId: string };
const ref = (params: Params) => ({
  source: params.source,
  skillId: params.skillId,
});

export const Route = createFileRoute("/_main/site/$source/$skillId/")({
  loader: ({ context, params }) => loadSkill(context.queryClient, ref(params)),
  headers: ({ params, loaderData }) => skillHeaders(ref(params), loaderData),
  head: ({ params, loaderData }) => skillHead(ref(params), loaderData),
  pendingComponent: withPendingScrollReset(SkillPageSkeleton),
  component: Page,
});

function Page() {
  return <SkillView {...ref(Route.useParams())} />;
}

import { createFileRoute } from "@tanstack/react-router";
import {
  loadSkillLayout,
  SkillLayout,
  SkillLayoutPending,
  skillLayoutHeaders,
} from "~/lib/skill-routes";

// A well-known skill page (app/(main)/site/[source]/[skillId]/ on Next). Source is the site's domain.
// Everything else lives in src/lib/skill-routes.tsx, shared by both trees.

type Params = { source: string; skillId: string };
const ref = (params: Params) => ({
  source: params.source,
  skillId: params.skillId,
});

export const Route = createFileRoute("/_main/site/$source/$skillId")({
  loader: ({ context, params }) =>
    loadSkillLayout(context.queryClient, ref(params)),
  headers: ({ params, loaderData }) =>
    skillLayoutHeaders(ref(params), loaderData),
  pendingComponent: SkillLayoutPending,
  component: Layout,
});

function Layout() {
  const params = Route.useParams();
  return (
    <SkillLayout
      skillRef={ref(params)}
      crumbs={[[params.source, `/site/${params.source}`]]}
    />
  );
}

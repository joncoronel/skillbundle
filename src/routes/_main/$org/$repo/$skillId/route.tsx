import { createFileRoute } from "@tanstack/react-router";
import {
  loadSkillLayout,
  SkillLayout,
  SkillLayoutPending,
  skillLayoutHeaders,
} from "@/lib/skill-routes";
import { withPendingScrollReset } from "@/lib/pending-scroll";

// A GitHub skill page. Source is `org/repo`.
// Everything else lives in src/lib/skill-routes.tsx, shared by both trees.

type Params = { org: string; repo: string; skillId: string };
const ref = (params: Params) => ({
  source: `${params.org}/${params.repo}`,
  skillId: params.skillId,
});

export const Route = createFileRoute("/_main/$org/$repo/$skillId")({
  loader: ({ context, params }) =>
    loadSkillLayout(context.queryClient, ref(params)),
  headers: ({ params, loaderData }) =>
    skillLayoutHeaders(ref(params), loaderData),
  pendingComponent: withPendingScrollReset(SkillLayoutPending),
  component: Layout,
});

function Layout() {
  const params = Route.useParams();
  return (
    <SkillLayout
      skillRef={ref(params)}
      crumbs={[
        [params.org, `/${params.org}`],
        [params.repo, `/${params.org}/${params.repo}`],
      ]}
    />
  );
}

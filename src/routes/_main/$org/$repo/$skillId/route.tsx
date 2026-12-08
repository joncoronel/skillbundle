import { createFileRoute, notFound, Outlet } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
  SkillMasthead,
  SkillMastheadSkeleton,
} from "@/components/skill-masthead";
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/cubby-ui/breadcrumbs";
import { skillHref } from "@/lib/skill-urls";
import { hasSkillCopies } from "@/lib/skill-cache";
import { skillPageTag } from "@/lib/cache-tags";
import { skillPageQuery } from "~/lib/skill-page-query";
import { skillPageCacheHeaders } from "~/server/cache-headers";

/**
 * The frame every skill tab shares (app/(main)/[org]/[repo]/[skillId]/
 * layout.tsx on Next): container, breadcrumb, h1, tab strip.
 *
 * The loader fetches the whole page's server data once. The Overview reads
 * the same React Query entry, so there is no second request.
 */
export const Route = createFileRoute("/_main/$org/$repo/$skillId")({
  loader: async ({ context, params }) => {
    const source = `${params.org}/${params.repo}`;
    const data = await context.queryClient.ensureQueryData(
      skillPageQuery(source, params.skillId),
    );
    if (!data) throw notFound();
    return { starsFailed: data.starsFailed };
  },
  // An hour instead of a week when the star count failed, so the next
  // rebuild retries GitHub (see src/server/cache-headers.ts).
  headers: ({ params, loaderData }) =>
    skillPageCacheHeaders(
      skillPageTag(`${params.org}/${params.repo}`, params.skillId),
      { short: loaderData?.starsFailed ?? false },
    ),
  pendingComponent: SkillLayoutPending,
  component: SkillLayout,
});

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-6xl px-4 pt-12 pb-24">{children}</div>;
}

function SkillLayoutPending() {
  return (
    <Frame>
      <SkillMastheadSkeleton />
    </Frame>
  );
}

function SkillLayout() {
  const { org, repo, skillId } = Route.useParams();
  const source = `${org}/${repo}`;
  const { data } = useSuspenseQuery(skillPageQuery(source, skillId));
  if (!data) return null;

  return (
    <Frame>
      <SkillMasthead
        skillId={skillId}
        base={skillHref(source, skillId)}
        hasCopies={hasSkillCopies(data.relations.copies)}
        breadcrumb={
          <Breadcrumb size="sm" className="mb-6">
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink render={<a href="/" />}>Home</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbLink render={<a href={`/${org}`} />}>
                  {org}
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbLink render={<a href={`/${source}`} />}>
                  {repo}
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{skillId}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
      />
      <Outlet />
    </Frame>
  );
}

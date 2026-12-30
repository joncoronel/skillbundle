import { createFileRoute, notFound } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
  OrgHeaderSkeleton,
  OrgHeaderView,
  OrgListSkeleton,
  OrgListView,
} from "@/components/listing-pages";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import { truncateWords } from "@/lib/seo";
import { orgListingQuery } from "@/lib/listing-queries";
import { listingHead } from "@/lib/page-head";
import { robotsMeta } from "@/lib/search-engines";
import { plural } from "@/lib/utils";
import { listingCacheHeaders } from "@/server/cache-headers";
import { withPendingScrollReset } from "@/lib/pending-scroll";

/**
 * An org's repos. Also what any top-level URL with no route of its own
 * lands on; an org with no skills is a 404.
 */
export const Route = createFileRoute("/_main/$org/")({
  loader: async ({ context, params }) => {
    const data = await context.queryClient.ensureQueryData(
      orgListingQuery(params.org),
    );
    if (data.repos.length === 0) throw notFound();
    return {
      repos: data.repos.length,
      skills: data.totalSkillCount,
      topInstalls: data.topInstalls,
    };
  },
  headers: () => listingCacheHeaders(),
  head: ({ params, loaderData }) =>
    loaderData
      ? listingHead(
          `${params.org} agent skills | SkillBundle`,
          truncateWords(
            `${plural(loaderData.skills, "agent skill")} from ${params.org}, across ${plural(loaderData.repos, "repository", "repositories")}. Install counts, change history and security audits for each.`,
            160,
          ),
          `/${params.org}`,
          "Organization on SkillBundle",
          robotsMeta(loaderData.topInstalls),
        )
      : {},
  pendingComponent: withPendingScrollReset(() => (
    <Frame>
      <OrgHeaderSkeleton />
      <OrgListSkeleton />
    </Frame>
  )),
  component: OrgPage,
});

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-6xl px-4 pt-12 pb-24">{children}</div>;
}

function OrgPage() {
  const { org } = Route.useParams();
  const { data } = useSuspenseQuery(orgListingQuery(org));
  return (
    <Frame>
      <OrgHeaderView org={org} />
      <DataErrorBoundary label="this organization's repositories">
        <OrgListView
          org={org}
          repos={data.repos}
          totalSkillCount={data.totalSkillCount}
          totalInstalls={data.totalInstalls}
        />
      </DataErrorBoundary>
    </Frame>
  );
}

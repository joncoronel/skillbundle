import { createFileRoute, notFound } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { GlobalSearchIcon } from "@hugeicons/core-free-icons";
import {
  SiteHeaderSkeleton,
  SiteHeaderView,
  SiteInstallCommandView,
  SourceListSkeleton,
  SourceListView,
} from "@/components/listing-pages";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import { truncateWords } from "@/lib/seo";
import { sourceHref } from "@/lib/skill-urls";
import { sourceListingQuery } from "@/lib/listing-queries";
import { listingHead } from "@/lib/page-head";
import { robotsMeta } from "@/lib/search-engines";
import { plural } from "@/lib/utils";
import { listingCacheHeaders } from "@/server/cache-headers";
import { withPendingScrollReset } from "@/lib/pending-scroll";

/** A well-known site's skills. */
export const Route = createFileRoute("/_main/site/$source/")({
  loader: async ({ context, params }) => {
    const data = await context.queryClient.ensureQueryData(
      sourceListingQuery(params.source),
    );
    if (data.skills.length === 0) throw notFound();
    return {
      skills: data.skills.length,
      topInstalls: Math.max(...data.skills.map((s) => s.installs)),
    };
  },
  headers: () => listingCacheHeaders(),
  head: ({ params, loaderData }) =>
    loaderData
      ? listingHead(
          `Agent skills from ${params.source} | SkillBundle`,
          truncateWords(
            `${plural(loaderData.skills, "agent skill")} published at ${params.source}, for Claude Code, Cursor and Codex. Install counts and change history for each.`,
            160,
          ),
          sourceHref(params.source),
          "Source skills on SkillBundle",
          robotsMeta(loaderData.topInstalls),
        )
      : {},
  pendingComponent: withPendingScrollReset(() => (
    <Frame>
      <SiteHeaderSkeleton />
      <SourceListSkeleton rows={4} />
    </Frame>
  )),
  component: SitePage,
});

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-6xl px-4 pt-12 pb-24">{children}</div>;
}

function SitePage() {
  const { source } = Route.useParams();
  const { data } = useSuspenseQuery(sourceListingQuery(source));
  return (
    <Frame>
      <SiteHeaderView source={source} />
      <SiteInstallCommandView source={source} wellKnown={data.wellKnown} />
      <DataErrorBoundary label="this source's skills">
        <SourceListView
          skills={data.skills}
          totalInstalls={data.totalInstalls}
          externalHref={`https://${source}`}
          externalIcon={GlobalSearchIcon}
          externalLabel={`Visit ${source}`}
        />
      </DataErrorBoundary>
    </Frame>
  );
}

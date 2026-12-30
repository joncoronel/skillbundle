import { createFileRoute, notFound } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { GlobalSearchIcon } from "@hugeicons/core-free-icons";
import { SourceSkeleton, SourceView } from "@/components/listing-pages";
import { PageFrame } from "@/components/page";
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
          `Agent skills from ${params.source} | Skillpeep`,
          truncateWords(
            `${plural(loaderData.skills, "agent skill")} published at ${params.source}, for Claude Code, Cursor and Codex. Install counts and change history for each.`,
            160,
          ),
          sourceHref(params.source),
          "Source skills on Skillpeep",
          robotsMeta(loaderData.topInstalls),
        )
      : {},
  pendingComponent: withPendingScrollReset(() => (
    <PageFrame>
      <SourceSkeleton rows={4} />
    </PageFrame>
  )),
  component: SitePage,
});

function SitePage() {
  const { source } = Route.useParams();
  const { data } = useSuspenseQuery(sourceListingQuery(source));
  return (
    <PageFrame>
      <DataErrorBoundary label="this source's skills">
        <SourceView
          source={source}
          skills={data.skills}
          totalInstalls={data.totalInstalls}
          wellKnown={data.wellKnown}
          outIcon={GlobalSearchIcon}
        />
      </DataErrorBoundary>
    </PageFrame>
  );
}

import { createFileRoute, notFound } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { GithubIcon } from "@hugeicons/core-free-icons";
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

/** A GitHub repo's skills. */
export const Route = createFileRoute("/_main/$org/$repo/")({
  loader: async ({ context, params }) => {
    const data = await context.queryClient.ensureQueryData(
      sourceListingQuery(`${params.org}/${params.repo}`),
    );
    if (data.skills.length === 0) throw notFound();
    return {
      skills: data.skills.length,
      topInstalls: Math.max(...data.skills.map((s) => s.installs)),
    };
  },
  headers: () => listingCacheHeaders(),
  head: ({ params, loaderData }) => {
    if (!loaderData) return {};
    const source = `${params.org}/${params.repo}`;
    return listingHead(
      `Agent skills in ${source} | Skillpeep`,
      truncateWords(
        `${plural(loaderData.skills, "agent skill")} published by ${source}, for Claude Code, Cursor and Codex. Install counts and change history for each.`,
        160,
      ),
      sourceHref(source),
      "Repository skills on Skillpeep",
      robotsMeta(loaderData.topInstalls),
    );
  },
  pendingComponent: withPendingScrollReset(() => (
    <PageFrame>
      <SourceSkeleton rows={6} />
    </PageFrame>
  )),
  component: RepoPage,
});

function RepoPage() {
  const { org, repo } = Route.useParams();
  const source = `${org}/${repo}`;
  const { data } = useSuspenseQuery(sourceListingQuery(source));
  return (
    <PageFrame>
      <DataErrorBoundary label="this repository's skills">
        <SourceView
          wellKnown={{}}
          source={source}
          skills={data.skills}
          totalInstalls={data.totalInstalls}
          outIcon={GithubIcon}
        />
      </DataErrorBoundary>
    </PageFrame>
  );
}

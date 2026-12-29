import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
  PublishersHeader,
  PublishersSkeleton,
  PublishersView,
} from "@/components/catalog-pages";
import { PageFrame } from "@/components/page";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import { SKILL_SYNC_TAG } from "@/lib/cache-tags";
import { metadata } from "@/pages/official/metadata";
import { curatedOwnersQuery } from "@/lib/catalog-queries";
import { pageHead } from "@/lib/page-head";
import { ogImageMeta } from "@/lib/og-meta";
import { listingCacheHeaders } from "@/server/cache-headers";
import { withPendingScrollReset } from "@/lib/pending-scroll";

/** The curated publishers. */
export const Route = createFileRoute("/_main/official")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(curatedOwnersQuery()),
  headers: () => listingCacheHeaders(SKILL_SYNC_TAG),
  head: () => {
    const head = pageHead(metadata);
    head.meta.push(
      ...ogImageMeta(
        "/official/opengraph-image",
        "Official skills on Skillpeep",
      ),
    );
    return head;
  },
  pendingComponent: withPendingScrollReset(() => (
    <PageFrame>
      <PublishersHeader />
      <PublishersSkeleton />
    </PageFrame>
  )),
  component: OfficialPage,
});

function OfficialPage() {
  const { data } = useSuspenseQuery(curatedOwnersQuery());
  return (
    <PageFrame>
      <PublishersHeader />
      <DataErrorBoundary label="the curated publishers">
        <PublishersView owners={data} />
      </DataErrorBoundary>
    </PageFrame>
  );
}

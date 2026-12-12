import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
  OfficialHeader,
  OfficialOwnersView,
  OfficialPageSkeleton,
} from "@/components/catalog-pages";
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
        "Official skills on SkillBundle",
      ),
    );
    return head;
  },
  pendingComponent: withPendingScrollReset(() => (
    <Frame>
      <OfficialHeader />
      <div className="mt-12">
        <OfficialPageSkeleton />
      </div>
    </Frame>
  )),
  component: OfficialPage,
});

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-6xl px-4 pt-12 pb-20">{children}</div>;
}

function OfficialPage() {
  const { data } = useSuspenseQuery(curatedOwnersQuery());
  return (
    <Frame>
      <OfficialHeader />
      <div className="mt-12">
        <DataErrorBoundary label="the curated publishers">
          <OfficialOwnersView owners={data} />
        </DataErrorBoundary>
      </div>
    </Frame>
  );
}

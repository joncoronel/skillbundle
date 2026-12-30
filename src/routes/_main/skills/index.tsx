import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
  CategoriesHeader,
  CategoryGridSkeleton,
  CategoryGridView,
} from "@/components/catalog-pages";
import { PageFrame } from "@/components/page";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import { metadata } from "@/pages/skills/metadata";
import { categoryCountsQuery } from "@/lib/catalog-queries";
import { pageHead } from "@/lib/page-head";
import { listingCacheHeaders } from "@/server/cache-headers";
import { withPendingScrollReset } from "@/lib/pending-scroll";

/** The category hub. Untagged, cached a day. */
export const Route = createFileRoute("/_main/skills/")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(categoryCountsQuery()),
  headers: () => listingCacheHeaders(null),
  head: () => pageHead(metadata),
  pendingComponent: withPendingScrollReset(() => (
    <PageFrame>
      <CategoriesHeader />
      <CategoryGridSkeleton />
    </PageFrame>
  )),
  component: CategoriesPage,
});

function CategoriesPage() {
  const { data } = useSuspenseQuery(categoryCountsQuery());
  return (
    <PageFrame>
      <CategoriesHeader />
      <DataErrorBoundary label="the category list">
        <CategoryGridView counts={data} />
      </DataErrorBoundary>
    </PageFrame>
  );
}

import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
  CategoriesHeader,
  CategoryGridSkeleton,
  CategoryGridView,
} from "@/components/catalog-pages";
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
    <Frame>
      <CategoriesHeader />
      <CategoryGridSkeleton />
    </Frame>
  )),
  component: CategoriesPage,
});

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-6xl px-4 pt-12 pb-24">{children}</div>;
}

function CategoriesPage() {
  const { data } = useSuspenseQuery(categoryCountsQuery());
  return (
    <Frame>
      <CategoriesHeader />
      <DataErrorBoundary label="the category list">
        <CategoryGridView counts={data} />
      </DataErrorBoundary>
    </Frame>
  );
}

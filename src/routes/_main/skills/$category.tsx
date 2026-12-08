import { createFileRoute, notFound } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
  CategoryHeaderSkeleton,
  CategoryHeaderView,
  CategoryListSkeleton,
  CategoryListView,
} from "@/components/catalog-pages";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import { CATEGORY_LABELS } from "@/convex/lib/categories";
import { categoryHref } from "@/lib/skill-urls";
import { truncateWords } from "@/lib/seo";
import { categorySkillsQuery } from "~/lib/catalog-queries";
import { listingHead } from "~/lib/listing-head";
import { listingCacheHeaders } from "~/server/cache-headers";

/**
 * One category's landing page (app/(main)/skills/[category]/page.tsx on
 * Next): its 60 most installed skills from Typesense. Untagged, a day.
 */
export const Route = createFileRoute("/_main/skills/$category")({
  loader: async ({ context, params }) => {
    const data = await context.queryClient.ensureQueryData(
      categorySkillsQuery(params.category),
    );
    if (!data) throw notFound();
    return { category: data.category, found: data.found, blurb: data.blurb };
  },
  headers: () => listingCacheHeaders(null),
  // Matches generateMetadata on Next.
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const label = CATEGORY_LABELS[loaderData.category];
    const { found } = loaderData;
    return listingHead(
      `${label} skills for Claude Code and Cursor | SkillBundle`,
      truncateWords(
        `${found ? `${found.toLocaleString("en-US")} agent skills` : "Agent skills"} for ${label}, ranked by installs. ${loaderData.blurb}`,
        160,
      ),
      categoryHref(loaderData.category),
    );
  },
  pendingComponent: () => (
    <Frame>
      <CategoryHeaderSkeleton />
      <CategoryListSkeleton />
    </Frame>
  ),
  component: CategoryPage,
});

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-6xl px-4 pt-12 pb-24">{children}</div>;
}

function CategoryPage() {
  const { category: slug } = Route.useParams();
  // Never null here: the loader turned an unknown slug into a 404.
  const data = useSuspenseQuery(categorySkillsQuery(slug)).data!;
  return (
    <Frame>
      <CategoryHeaderView category={data.category} blurb={data.blurb} />
      <DataErrorBoundary label="this category's skills">
        <CategoryListView
          category={data.category}
          skills={data.skills}
          found={data.found}
        />
      </DataErrorBoundary>
    </Frame>
  );
}

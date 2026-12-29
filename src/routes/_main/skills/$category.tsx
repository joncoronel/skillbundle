import { createFileRoute, notFound } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { CategorySkeleton, CategoryView } from "@/components/catalog-pages";
import { PageFrame } from "@/components/page";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import { CATEGORY_LABELS } from "@shared/categories";
import { categoryHref } from "@/lib/skill-urls";
import { truncateWords } from "@/lib/seo";
import { categorySkillsQuery } from "@/lib/catalog-queries";
import { listingHead } from "@/lib/page-head";
import { listingCacheHeaders } from "@/server/cache-headers";
import { withPendingScrollReset } from "@/lib/pending-scroll";

/**
 * One category's landing page: its 60 most installed skills from
 * Typesense. Untagged, a day.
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
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const label = CATEGORY_LABELS[loaderData.category];
    const { found } = loaderData;
    return listingHead(
      `${label} skills for Claude Code and Cursor | Skillpeep`,
      truncateWords(
        `${found ? `${found.toLocaleString("en-US")} agent skills` : "Agent skills"} for ${label}, ranked by installs. ${loaderData.blurb}`,
        160,
      ),
      categoryHref(loaderData.category),
    );
  },
  pendingComponent: withPendingScrollReset(() => (
    <PageFrame>
      <CategorySkeleton />
    </PageFrame>
  )),
  component: CategoryPage,
});

function CategoryPage() {
  const { category: slug } = Route.useParams();
  // Never null here: the loader turned an unknown slug into a 404.
  const data = useSuspenseQuery(categorySkillsQuery(slug)).data!;
  return (
    <PageFrame>
      <DataErrorBoundary label="this category's skills">
        <CategoryView
          category={data.category}
          blurb={data.blurb}
          skills={data.skills}
          found={data.found}
        />
      </DataErrorBoundary>
    </PageFrame>
  );
}

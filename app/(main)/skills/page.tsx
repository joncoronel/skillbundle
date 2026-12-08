import type { Metadata } from "next";
import { Suspense } from "react";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import { loadCategoryCounts } from "@/lib/category-counts";
import { CATEGORIES_PATH } from "@/lib/skill-urls";
import {
  CategoriesHeader,
  CategoryGridSkeleton,
  CategoryGridView,
} from "@/components/catalog-pages";

/**
 * The category hub: one link to each of the 28 category pages.
 *
 * Its job is structural before it is editorial. The catalog had no tier
 * between the home page and ~16k skill pages, so link equity had nowhere to
 * flow and 13,556 URLs sat "Discovered - currently not indexed" (TODO.md,
 * "Search: the indexing gap"). This is that tier: linked from the footer and
 * from every category breadcrumb, linking down to 28 pages that each link to
 * 60 skills.
 *
 * Fully static. `loadCategoryCounts` is one cached facet query, so the whole
 * page prerenders and the counts refresh in the background once a day.
 */

const TITLE = "Browse agent skills by category | SkillBundle";
const DESCRIPTION =
  "Every category of agent skill for Claude Code, Cursor and Codex: frontend, testing, security, databases, docs and 23 more. Ranked by installs.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: CATEGORIES_PATH },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    type: "website",
    url: CATEGORIES_PATH,
  },
};

export default function CategoriesPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-12 pb-24">
      <CategoriesHeader />

      {/* Suspense INSIDE the boundary, per components/data-error-boundary.tsx
          ("place it around an existing Suspense, not inside it"). Without one,
          a cold cache suspends past this point to the route level and the
          breadcrumb, h1 and blurb wait with the grid instead of streaming. */}
      <DataErrorBoundary label="the category list">
        <Suspense fallback={<CategoryGridSkeleton />}>
          <CategoryGrid />
        </Suspense>
      </DataErrorBoundary>
    </div>
  );
}

async function CategoryGrid() {
  const counts = await loadCategoryCounts();
  return <CategoryGridView counts={counts} />;
}

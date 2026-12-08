import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import { loadCategorySkills } from "@/lib/category-skills";
import {
  CATEGORY_KEYS,
  CATEGORY_LABELS,
  categoryKeyFromSlug,
  type CategoryKey,
} from "@/convex/lib/categories";
import { categoryHref, categorySlug } from "@/lib/skill-urls";
import { truncateWords } from "@/lib/seo";
import { NOT_FOUND_ROBOTS } from "@/lib/soft-404";
import { categoryBlurb } from "@/lib/category-blurb";
import {
  CategoryHeaderSkeleton,
  CategoryHeaderView,
  CategoryListSkeleton,
  CategoryListView,
} from "@/components/catalog-pages";

type Params = Promise<{ category: string }>;

/**
 * One landing page per category.
 *
 * Why this route exists at all is in TODO.md, "Search: the indexing gap". The
 * short version: every skill page already links to its categories, and until
 * this shipped those links went to `/?cat=<key>` — the home page with a
 * client-side filter, which canonicalises to `/`. So roughly 16k internal
 * links pointed at one page, the catalog had almost no link graph of its own
 * (a skill page had 23 internal links, two of them to other catalog pages),
 * and nothing on the site targeted "<topic> skills for Claude Code", which is
 * the shape of query this product should win.
 *
 * ── A closed param set ────────────────────────────────────────────────────
 *
 * Unlike every other catalog route, the param set here is CLOSED: 28 keys in
 * `convex/lib/categories.ts`, and a key is only added by a code change that
 * also re-tags the catalog. So `generateStaticParams` returns all 28 and every
 * one prerenders.
 *
 * Two things that does NOT buy, both of which were assumed once and are wrong:
 *
 *   - It does not exempt the route from passing `params` into `<Suspense>`.
 *     See the note on the page component.
 *   - It does not let the route reject unknown slugs with a real 404.
 *     `dynamicParams = false` is unavailable under Cache Components (the
 *     documented replacement is `notFound()` when the param does not resolve —
 *     migrating-to-cache-components.md, "`dynamicParams` is not supported"),
 *     and that replacement answers 200 with a `noindex`. See the check in
 *     `generateMetadata`.
 */

export function generateStaticParams() {
  return CATEGORY_KEYS.map((key) => ({ category: categorySlug(key) }));
}

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { category: slug } = await params;
  const category = categoryKeyFromSlug(slug);
  // Metadata rather than `notFound()` here, matching the catalog routes: the
  // page below does call `notFound()`, but it renders inside the committed
  // response, so the status is 200 and the meta tag is what keeps the URL out
  // of the index. `NOT_FOUND_ROBOTS` adds the `nofollow` that Next's own late
  // injection leaves off. See lib/soft-404.ts.
  //
  // Verified against a production build: `/skills/nonsense` answers 200 with
  // the not-found body and `noindex`. Low-stakes here — the sitemap lists only
  // the 28 real slugs and nothing links to any other — but a route that is
  // inconsistent with the other four is a route someone has to re-derive.
  if (!category) {
    return {
      title: "Category not found | SkillBundle",
      robots: NOT_FOUND_ROBOTS,
    };
  }

  const label = CATEGORY_LABELS[category];
  // Guarded like the other catalog routes: `generateMetadata` resolves outside
  // every boundary, so an unguarded Typesense failure here rejects before
  // `DataErrorBoundary` can render and takes the whole route down. Falling back
  // to a countless title keeps the page up.
  const found = (await loadCategorySkills(category).catch(() => null))?.found;

  const title = `${label} skills for Claude Code and Cursor | SkillBundle`;
  const description = truncateWords(
    `${found ? `${found.toLocaleString("en-US")} agent skills` : "Agent skills"} for ${label}, ranked by installs. ${categoryBlurb(category)}`,
    160,
  );

  return {
    title,
    description,
    alternates: { canonical: categoryHref(category) },
    openGraph: {
      title,
      description,
      type: "website",
      url: categoryHref(category),
    },
  };
}

/**
 * The category behind a URL slug, or a 404.
 *
 * Both render paths need it and both must agree: two copies of the not-found
 * branch can drift into a resolved header sitting above a 404 body.
 * `generateMetadata` keeps its own nullable lookup, because it must return
 * metadata rather than throw.
 */
async function resolveCategory(params: Params): Promise<CategoryKey> {
  const { category: slug } = await params;
  const category = categoryKeyFromSlug(slug);
  if (!category) notFound();
  return category;
}

// Synchronous, with the `params` promise passed DOWN into the boundaries —
// the same rule docs/architecture.md imposes on `/[org]`, `/[org]/[repo]` and
// `/site/[source]`, and for the same reason.
//
// This route did `await params` here at first, on the reasoning that a closed
// param set means every page is prerendered and there is no shared App Shell
// to empty. That reasoning is wrong, and Next's instant validation says so in
// the dev overlay: Partial Prefetching builds ONE App Shell per ROUTE and
// reuses it for every `<Link>` into it, whether or not each param is also
// prerendered separately. So an await up here put the h1, the blurb and both
// skeletons behind an unknown value, and every client navigation from the hub
// into a category blocked.
//
// The e2e guard added with this route did not catch it, which is worth
// recording: it asserted the shell on a DIRECT LOAD, and a direct load has the
// URL, so it looks correct either way. That is the exact asymmetry AGENTS.md
// warns about. The guard is now a client navigation, hub -> category.
export default function CategoryPage({ params }: { params: Params }) {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-12 pb-24">
      <Suspense fallback={<CategoryHeaderSkeleton />}>
        <CategoryHeader params={params} />
      </Suspense>

      <DataErrorBoundary label="this category's skills">
        <Suspense fallback={<CategoryListSkeleton />}>
          <CategoryList params={params} />
        </Suspense>
      </DataErrorBoundary>
    </div>
  );
}

async function CategoryHeader({ params }: { params: Params }) {
  const category = await resolveCategory(params);
  return (
    <CategoryHeaderView category={category} blurb={categoryBlurb(category)} />
  );
}

async function CategoryList({ params }: { params: Params }) {
  const category = await resolveCategory(params);
  const { skills, found } = await loadCategorySkills(category);
  return <CategoryListView category={category} skills={skills} found={found} />;
}

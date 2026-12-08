import { createServerFn } from "@tanstack/react-start";
import { setResponseHeaders } from "@tanstack/react-start/server";
import { fetchQuery } from "convex/nextjs";
import { api } from "@/convex/_generated/api";
import { HOME_POPULAR_TAG, SKILL_SYNC_TAG } from "@/lib/cache-tags";
import { loadCategoryCounts } from "@/lib/category-counts";
import { loadCategorySkills } from "@/lib/category-skills";
import { categoryKeyFromSlug } from "@/convex/lib/categories";
import { categoryBlurb } from "@/lib/category-blurb";
import { listingCacheHeaders } from "./cache-headers";

/**
 * Server data for the catalog pages (home, /official, /skills and each
 * category), one GET call each, cached like the page (see
 * listingCacheHeaders): a hard load runs it in the render, a client
 * navigation fetches it from Workers Cache.
 */

/** Home: the 30 most popular skills the explorer opens on
 *  (app/(main)/page.tsx on Next). */
export const getHomePopular = createServerFn({ method: "GET" }).handler(
  async () => {
    setResponseHeaders(new Headers(listingCacheHeaders(HOME_POPULAR_TAG)));
    return fetchQuery(api.skills.listPopularSkills, {
      paginationOpts: { numItems: 30, cursor: null },
    });
  },
);

/** /official: the curated publishers. */
export const getCuratedOwners = createServerFn({ method: "GET" }).handler(
  async () => {
    setResponseHeaders(new Headers(listingCacheHeaders(SKILL_SYNC_TAG)));
    return fetchQuery(api.curated.listCuratedOwners, {});
  },
);

/** /skills: how many skills each category has (Typesense facet counts). */
export const getCategoryCounts = createServerFn({ method: "GET" }).handler(
  async () => {
    setResponseHeaders(new Headers(listingCacheHeaders(null)));
    return loadCategoryCounts();
  },
);

/** /skills/[category]: the category's 60 most installed skills, and its
 *  descriptive paragraph (worked out here so the category definitions stay
 *  on the server). `null` for a slug that isn't a category: a 404. */
export const getCategorySkills = createServerFn({ method: "GET" })
  .validator((slug: string) => {
    if (typeof slug !== "string" || slug.length > 100)
      throw new Error("invalid input");
    return slug;
  })
  .handler(async ({ data: slug }) => {
    setResponseHeaders(new Headers(listingCacheHeaders(null)));
    const category = categoryKeyFromSlug(slug);
    if (!category) return null;
    return {
      category,
      blurb: categoryBlurb(category),
      ...(await loadCategorySkills(category)),
    };
  });

import "@tanstack/react-start/server-only";
import type { CategoryKey } from "@/convex/lib/categories";
// Server only: the ~11 KB of definitions must never reach a browser bundle.
// That file's header says "server-only" but does not enforce it; this module
// does. Callers pass the resulting string to CategoryHeaderView
// (src/components/catalog-pages.tsx).
import { CATEGORY_DEFINITIONS } from "@/convex/lib/categoryDefinitions";

/**
 * The category page's descriptive paragraph, and the lead of its meta
 * description.
 *
 * Reused from what the TAGGER reads rather than written separately, so the page
 * cannot describe a category differently from how skills are assigned to it.
 * 28 hand-written blurbs would drift the first time a `doesNotCount` line was
 * sharpened, and nothing would catch it.
 */
export function categoryBlurb(key: CategoryKey): string {
  return CATEGORY_DEFINITIONS[key].counts;
}

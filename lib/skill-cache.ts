import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { skillPageTag } from "./cache-tags";
import { fetchQuery } from "convex/nextjs";
import { api } from "@/convex/_generated/api";

/**
 * The cached loaders behind every skill page (Overview and tabs).
 *
 * ── How these stay fresh (Dec 2026, plans/010-skill-page-cache.md) ────────
 *
 * All three loaders below carry ONE tag, the skill's own (`skillPageTag` in
 * lib/cache-tags.ts), and live for weeks. Convex queues that tag whenever
 * something the page shows changes (convex/lib/pageRevalidation.ts lists what
 * counts), and a cron clears queued pages within ~10 minutes. So a page is
 * rebuilt when it changed and someone opens it, not every day.
 *
 * Install counts, the week's gain, the sparkline and rank are NOT in here.
 * They move daily for most skills, so keeping them in the cached page meant a
 * daily rebuild of every visited page: the daily `skill-sync` ping cleared all
 * ~103k at once, and crawlers revisit a page every few days. They now load in
 * the browser (hooks/use-live-insights.ts), so the cached page holds only a
 * skeleton there. The JSON-LD and meta description still use the cached skill
 * row's count, which can be days old.
 *
 * The weekly timer (`cacheLife("weeks")`: revalidate 7d, expire 30d) is the
 * fallback for a writer that forgot to queue, and the only refresh for copies
 * (aliases and forks), whose source chain is weekly anyway.
 *
 * History: until Dec 2026 these used two catalog-wide tags split by cadence,
 * "skill-sync" (cleared daily by the sync) and "skill-content" (cleared ~4x
 * every morning by the content chain, changed or not). TODO.md "Per-skill
 * cache tags" has the reasoning that led here.
 */
/**
 * The skill row. Lives here rather than beside the detail page's other loaders
 * because TWO separate passes need it, and `'use cache'` keys on function
 * identity + args — so two textually identical loaders are two cache entries,
 * each written and expired independently. The consumers:
 *
 *   1. the detail page body (components/skill-detail-page.tsx),
 *   2. that route's `generateMetadata` pass (lib/skill-tab-route.tsx).
 *
 * The skill OG card used to be a third consumer. It no longer reads the row at
 * all (see `skillOgImage` in lib/og/images.tsx). Same reasoning as the shared
 * loader in lib/source-skills.ts.
 *
 * `'use cache'` also isolates `fetchQuery`'s forced `no-store` behind a cache
 * boundary, which is what lets these routes prerender a static shell at all.
 *
 * Lifetime and tag: see the header. The row's `installs` is what the server
 * HTML and the meta description show before the live count loads, so it can
 * be as old as this entry.
 */
export async function loadSkill(source: string, skillId: string) {
  "use cache";
  cacheLife("weeks");
  cacheTag(skillPageTag(source, skillId));
  return fetchQuery(api.skills.getBySourceAndSkillId, { source, skillId });
}

/**
 * How many versions the History tab asks for. Passed explicitly rather than
 * left to the query's own default, because the UI has to know when the list it
 * received is capped: at the cap the oldest row is the 50th newest change, not
 * the start of tracking, and a "tracked since" date read off it is wrong.
 */
export const SKILL_VERSION_LIMIT = 50;

/**
 * Does this skill have copies? One spelling, because both layouts' tab strips
 * and the Copies route's own guard all ask it, and a site that spells it
 * differently is a site that can disagree with the tab strip about whether the
 * route exists. The record card takes the COUNT rather than the predicate, so
 * it reads `copyCount` below instead.
 */
export function hasSkillCopies(copies: {
  aliases: unknown[];
  forks: unknown[];
}): boolean {
  return copies.aliases.length > 0 || copies.forks.length > 0;
}

/** How many other places publish this content, for the record card's row. */
export function copyCount(copies: {
  aliases: unknown[];
  forks: unknown[];
}): number {
  return copies.aliases.length + copies.forks.length;
}

// ── The per-skill loaders shared by the Overview and the tab routes ──────────
//
// `fetchQuery` forces `cache: "no-store"` on its underlying fetch, which would
// block prerendering. Each loader is a `'use cache'` function: that isolates the
// no-store fetch behind a cache boundary and keys the result by its args
// (source, skillId), so every route prerenders a static shell and the
// `generateMetadata` pass, the page body, and each tab share one entry.
//
// loadAudits: per-skill tag and weekly life, like the others. Its writer
// (`upsertSkillAudits` in convex/audits.ts) queues the page only when what the
// Security tab shows changed, ignoring a provider re-stamping `auditedAt` under
// an identical verdict. That re-stamp is what sank the Aug 2026 attempt at a
// shared "skill-audit" tag: it fired nearly every day. Per skill it doesn't
// matter, because only that skill's page is cleared.

export async function loadAudits(source: string, skillId: string) {
  "use cache";
  cacheLife("weeks");
  cacheTag(skillPageTag(source, skillId));
  const row = await fetchQuery(api.audits.getBySourceAndSkillId, {
    source,
    skillId,
  });
  return row?.audits ?? null;
}

// The rest of a skill page's data, in ONE cache entry:
//
//   copies   — duplicate/rename relationships: the live skill a renamed alias
//              points to, plus aliases (same repo, other names) and forks
//              (different repos, same content). Populated by
//              resolveRepoIdentities on the weekly duplicate chain, so it
//              refreshes on the weekly timer. The page uses it for the copy
//              count, the rename line and whether the Copies tab exists; the
//              tab's ranked list and its install counts load in the browser
//              (components/skill-copies-live.tsx).
//   versions — version history for the History tab, written on the
//              content-refresh path (which queues the page).
//
// Named loadSkillSyncData until Dec 2026, when it also held `insights`
// (install count, rank, snapshots) under the daily "skill-sync" tag. Those now
// load live in the browser; see the header.
//
// One entry rather than one per field: they share a tag, so they would always
// be cleared together, and each entry is its own ISR write.
export async function loadSkillRelations(source: string, skillId: string) {
  "use cache";
  cacheLife("weeks");
  cacheTag(skillPageTag(source, skillId));
  const [copies, versions] = await Promise.all([
    fetchQuery(api.duplicates.getSkillCopies, { source, skillId }),
    fetchQuery(api.skillVersions.listForSkill, {
      source,
      skillId,
      limit: SKILL_VERSION_LIMIT,
    }),
  ]);
  return { copies, versions };
}

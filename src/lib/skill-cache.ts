import "@tanstack/react-start/server-only";
import type { FunctionReturnType } from "convex/server";
import { fetchQuery, type FieldsExist } from "@/lib/convex-server";
import { api } from "@convex/_generated/api";
import { USE_D1 } from "@/lib/backend";
import type {
  SkillAudits,
  SkillCopiesData,
  SkillDetail,
  SkillVersion,
} from "@/lib/catalog-types";
import { SKILL_VERSION_LIMIT } from "@/lib/skill-copies";
import { database } from "@/server/d1/bindings";
import {
  getAudits,
  getSkill,
  getSkillCopies,
  listVersions,
} from "@/server/d1/catalog";

/**
 * The server-side reads behind every skill page (Overview and tabs), called by
 * `getSkillPage` (src/server/skill-page.ts). Server-only: the browser gets
 * their results through that server function, never these imports. The
 * browser-safe helpers that used to live here are in src/lib/skill-copies.ts.
 *
 * ── How the pages they feed stay fresh (Dec 2026, plans/010-skill-page-cache.md)
 *
 * The page (and its server-function response) is cached whole in Workers
 * Cache under ONE tag, the skill's own (`skillPageTag` in src/lib/cache-tags.ts),
 * for a week. Convex queues that tag whenever something the page shows
 * changes (convex/lib/pageRevalidation.ts lists what counts), and a cron
 * purges queued pages within ~10 minutes. So a page is rebuilt when it
 * changed and someone opens it, not every day. The week's expiry is the
 * fallback for a writer that forgot to queue, and the only refresh for
 * copies (aliases and forks), whose source chain is weekly anyway.
 *
 * Install counts, the week's gain, the sparkline and rank are NOT in here.
 * They move daily for most skills, so keeping them in the cached page would
 * mean rebuilding every visited page daily. They load in the browser
 * (src/hooks/use-live-insights.ts), so the cached page holds only a skeleton
 * there. The JSON-LD and meta description still use the skill row's count,
 * which can be days old.
 *
 * History: until Dec 2026 the cached pieces used two catalog-wide tags split
 * by cadence, "skill-sync" (cleared daily by the sync) and "skill-content"
 * (cleared ~4x every morning by the content chain, changed or not). TODO.md
 * "Per-skill cache tags" has the reasoning that led here.
 */

// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _SkillFieldsExist = FieldsExist<
  Omit<SkillDetail, "createdAt">,
  NonNullable<FunctionReturnType<typeof api.skills.getBySourceAndSkillId>>
>;

/** The skill row. Its `installs` is what the server HTML and the meta
 *  description show before the live count loads. */
export async function loadSkill(
  source: string,
  skillId: string,
): Promise<SkillDetail | null> {
  if (USE_D1) return getSkill(database(), source, skillId);
  const row = await fetchQuery(api.skills.getBySourceAndSkillId, {
    source,
    skillId,
  });
  return row && { ...row, createdAt: row._creationTime };
}

/**
 * The Security tab's verdicts. Their writer (`upsertSkillAudits` in
 * convex/audits.ts) queues the page only when what the tab shows changed,
 * ignoring a provider re-stamping `auditedAt` under an identical verdict.
 * That re-stamp is what sank the Aug 2026 attempt at a shared "skill-audit"
 * tag: it fired nearly every day. Per skill it doesn't matter, because only
 * that skill's page is cleared.
 */
export async function loadAudits(
  source: string,
  skillId: string,
): Promise<SkillAudits | null> {
  if (USE_D1) return getAudits(database(), source, skillId);
  const row = await fetchQuery(api.audits.getBySourceAndSkillId, {
    source,
    skillId,
  });
  return row?.audits ?? null;
}

/**
 * The rest of a skill page's data:
 *
 *   copies   — duplicate/rename relationships: the live skill a renamed alias
 *              points to, plus aliases (same repo, other names) and forks
 *              (different repos, same content). Populated by
 *              resolveRepoIdentities on the weekly duplicate chain. The page
 *              uses it for the copy count, the rename line and whether the
 *              Copies tab exists; the tab's ranked list and its install
 *              counts load in the browser (src/components/skill-copies-live.tsx).
 *   versions — version history for the History tab, written on the
 *              content-refresh path (which queues the page).
 *
 * Named loadSkillSyncData until Dec 2026, when it also held install counts,
 * rank and snapshots; those now load live in the browser (see the header).
 */
export async function loadSkillRelations(
  source: string,
  skillId: string,
): Promise<{ copies: SkillCopiesData; versions: SkillVersion[] }> {
  if (USE_D1) {
    const db = database();
    const [copies, versions] = await Promise.all([
      getSkillCopies(db, source, skillId),
      listVersions(db, source, skillId, SKILL_VERSION_LIMIT),
    ]);
    return { copies, versions };
  }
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

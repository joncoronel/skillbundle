/**
 * Queue a skill's page for a cache clear on the site.
 *
 * Skill pages are cached for weeks under one tag per skill (src/lib/cache-tags.ts
 * `skillPageTag`, plans/010-skill-page-cache.md). Call this from any mutation
 * that changes something a skill page shows, in the same transaction as the
 * change, so the clear can't be lost between the write and a ping:
 *
 *   - the skill row: content, description, name, `contentUpdatedAt`, and the
 *     `isDelisted`, `hasContentFetchError`, `isGitHubOnly` and `curatedOwner`
 *     flags
 *   - a new or recreated skill row (a visit before it existed cached a 404)
 *   - a new `skillVersions` row
 *   - a changed audit verdict
 *
 * NOT install counts, ranks or snapshots: the page loads those live in the
 * browser. Queueing on those would rebuild every page every day, which is the
 * cost this exists to remove.
 *
 * A writer that is missed is not stuck forever: every skill-page entry also
 * goes stale on its own after a week (`skillPageCacheHeaders` in
 * src/server/cache-headers.ts) and is rebuilt on a later visit. Copies (aliases
 * and forks) rely on that timer, since their source chain is itself weekly.
 *
 * One row per tag, so a skill changed several times before the next drain is
 * cleared once. `pageRevalidation:drain` sends the rows.
 */
import type { MutationCtx } from "../_generated/server";
import { skillPageTag } from "../../src/lib/cache-tags";

export async function queueSkillPage(
  ctx: MutationCtx,
  source: string,
  skillId: string,
): Promise<void> {
  const tag = skillPageTag(source, skillId);
  const queuedAt = Date.now();
  const queued = await ctx.db
    .query("pendingRevalidations")
    .withIndex("by_tag", (q) => q.eq("tag", tag))
    .first();
  // Already queued: stamp it again rather than adding a row. If a drain is
  // sending this tag right now, the new stamp keeps it from deleting the
  // row, so this change gets its own clear on the next run.
  if (queued) await ctx.db.patch(queued._id, { queuedAt });
  else await ctx.db.insert("pendingRevalidations", { tag, queuedAt });
}

// ---------------------------------------------------------------------------
// Reconcile skills the leaderboard sync doesn't maintain
// ---------------------------------------------------------------------------
//
// syncSkills only stamps skills it sees on the all-time leaderboard, and that
// listing is a full window: skills.sh serves at most 100,000 rows, so every new
// skill pushes the least-installed one out. Those skills are still live (62 of 64
// sampled on Dec 23 2026), a few hundred leave a day, and without this job
// markDelistedSkills would remove them all after 30 days unseen. It also covers
// skills the listing never had (manual adds, coverage gaps).
//
//   1. Find skills no sync touched in a week, or in a day for
//      popular ones (cheap indexed summary scan).
//   2. Keep only the HEALTHY ones — working SKILL.md URL, no content-fetch
//      error, discovery not exhausted. The broke ones are genuinely dead/moved
//      upstream (install fails); leave them unstamped so the 30-day delist
//      removes them.
//   3. For each healthy one, re-fetch its install count from the v1 detail
//      endpoint (reliable for live skills), then update + snapshot + stamp
//      lastSeenInApi — the stamp is what spares it from delisting.
//
// Detail is trustworthy here precisely because we restrict to healthy skills;
// it serves stale/inflated counts only for dead/renamed ones, which fail the
// health filter. Duplicate detection is deliberately NOT done here — every
// upstream signal for it is unreliable; it's a separate Phase 2 concern.
//
// Run with { dryRun: true } to see the classification (healthy vs broke) with no
// detail calls or writes — it's derived purely from our own DB fields.

import {
  internalAction,
  internalQuery,
  type ActionCtx,
} from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { revalidateSiteTag } from "./lib/revalidate";
import { appDay } from "./lib/appDay";
import { drainRefreshBatch } from "./lib/detailRefresh";
import { isDeadRenamedAlias } from "./lib/source";
import { isRefreshHealthy } from "./lib/skillHealth";
import { CATALOG_MAX_ROWS, maxIterForRows } from "./lib/pagination";

// Refresh a skill once it has gone this long unseen. Weekly, not daily: off-list
// skills barely gain installs, and there are ~12,000 of them. The missing hour
// absorbs jitter, so a row refreshed at 07:00 is due again on the 7th day and not
// the 8th.
const REFRESH_AFTER_MS = (7 * 24 - 1) * 60 * 60 * 1000;
// Popular ones are the exception: few are off-list (26 on Dec 23 2026), their counts do move,
// and a week-old number shows. Under 24h so yesterday's refresh is due again.
const POPULAR_INSTALLS = 500;
const POPULAR_REFRESH_AFTER_MS = 23 * 60 * 60 * 1000;
// Detail calls per daily run, oldest rows first. A normal day needs ~2,000. This
// is what stops a long sync outage, when the whole catalog looks due, from
// hammering the endpoint. Until Dec 2026 the job instead gave up when more than
// 3,000 rows looked stale; the off-list population passed that for good in
// November, so the job did nothing for a month and live skills were delisted.
export const MAX_REFRESH_PER_RUN = 5000;
// Rows per invocation. At one call each, well inside an action's 10 minutes.
const RECONCILE_PAGE = 150;
const RECONCILE_MAX_ITER = maxIterForRows(CATALOG_MAX_ROWS, RECONCILE_PAGE);
// Tripwire for the dead-but-installable population (see docs/skill-lifecycle.md,
// "Dead-but-installable skills & the Fix 2 decision"). Each such skill 404s once
// a day from day 7 to its delisting on day 30. About 3% of off-list skills are
// gone, so a couple of hundred is normal.
const RECONCILE_GONE_WARN = 500;

/**
 * Chain the Typesense catalog sync off this job's completion — the last step
 * of the daily pipeline whose data the search index mirrors (installs, delist
 * flags, lastSeenInApi). Chained rather than wall-clock-scheduled so the sync
 * can't race a still-running reconcile; syncCatalog's own run lock backstops
 * any remaining overlap (e.g. a manual run). Gated like cron registration
 * (CRONS_ENABLED, prod only) so a manual dev reconcile doesn't schedule a sync
 * on a deployment without Typesense env. Audit/content facets may still lag
 * their own pipeline branch by a run — they self-heal the next day.
 */
async function chainTypesenseSync(ctx: ActionCtx) {
  if (process.env.CRONS_ENABLED !== "true") return;
  await ctx.scheduler.runAfter(0, internal.typesense.syncCatalog, {});
}

// The per-row projection listUnseenSummaries returns and the action filters.
// Named once so the query's .map() and the filter can't drift apart
// (mirrors RefreshableSkill in lib/detailRefresh).
type UnseenSummary = {
  source: string;
  skillId: string;
  name: string;
  isDuplicate: boolean;
  installs: number;
  lastSeenInApi: number;
  hasContentFetchError: boolean;
  hasSkillMdUrl: boolean;
  discoveryFailCount: number;
  repoLiveName?: string;
  isGitHubOnly: boolean;
};

export const listUnseenSummaries = internalQuery({
  args: { cursor: v.optional(v.string()), cutoff: v.number() },
  handler: async (ctx, { cursor, cutoff }) => {
    // Indexed range: only non-delisted rows last seen before the cutoff (caller
    // pins it so the boundary is identical across pages). Same shape as
    // listStaleSummaries, just a 23h cutoff instead of 30 days. The caller drops the
    // rows that are only due weekly.
    const result = await ctx.db
      .query("skillSummaries")
      .withIndex("by_isDelisted_lastSeenInApi", (q) =>
        q.eq("isDelisted", false).lt("lastSeenInApi", cutoff),
      )
      .paginate({ numItems: RECONCILE_PAGE, cursor: cursor ?? null });

    const entries = result.page.map((s): UnseenSummary => ({
      source: s.source,
      skillId: s.skillId,
      name: s.name,
      isDuplicate: s.isDuplicate ?? false,
      installs: s.installs,
      lastSeenInApi: s.lastSeenInApi,
      hasContentFetchError: s.hasContentFetchError ?? false,
      hasSkillMdUrl: s.hasSkillMdUrl ?? false,
      discoveryFailCount: s.discoveryFailCount ?? 0,
      // Live "owner/repo" from rename resolution; differs from `source` when
      // this row is a dead renamed alias (the detail endpoint serves a stale
      // inflated count for those, so reconcile must not refresh from it).
      repoLiveName: s.repoLiveName,
      isGitHubOnly: s.isGitHubOnly ?? false,
    }));

    return {
      entries,
      nextCursor: result.continueCursor,
      isDone: result.isDone,
    };
  },
});

/**
 * One page per invocation, handing its position and totals to the next.
 *
 * The cursor is safe while we stamp: `cutoff` is pinned for the whole run, a
 * refreshed row leaves the range (lastSeenInApi = now), and one that 404s stays
 * behind the cursor. So skipped rows can never hold up the ones after them.
 */
export const reconcileUnseenSkills = internalAction({
  args: {
    // Classify + log without any detail calls or writes (uses only DB fields).
    dryRun: v.optional(v.boolean()),
    // Pinned snapshot day, threaded through reschedules so a continuation/retry
    // writes into the same LA-day bucket (see syncSkills' day pinning).
    day: v.optional(v.string()),
    // Continuation state; a fresh start passes none of it.
    cutoff: v.optional(v.number()),
    cursor: v.optional(v.string()),
    iteration: v.optional(v.number()),
    refreshed: v.optional(v.number()),
    gone: v.optional(v.number()),
    attempted: v.optional(v.number()),
    skipped: v.optional(v.number()),
  },
  returns: v.object({
    due: v.number(), // rows this run would refresh or has tried to
    skipped: v.number(), // not due yet, broke, renamed or GitHub-only
    refreshed: v.number(),
    gone: v.number(),
    done: v.boolean(),
  }),
  // Explicit annotation — runQuery/runMutation into internal.* otherwise pulls
  // the whole api type into an inference cycle.
  handler: async (
    ctx,
    args,
  ): Promise<{
    due: number;
    skipped: number;
    refreshed: number;
    gone: number;
    done: boolean;
  }> => {
    const day = args.day ?? appDay(Date.now() - 60 * 60 * 1000);
    const cutoff = args.cutoff ?? Date.now() - POPULAR_REFRESH_AFTER_MS;
    const weeklyCutoff = cutoff + POPULAR_REFRESH_AFTER_MS - REFRESH_AFTER_MS;
    const iteration = args.iteration ?? 0;
    let refreshed = args.refreshed ?? 0;
    let gone = args.gone ?? 0;
    let attempted = args.attempted ?? 0;
    let skipped = args.skipped ?? 0;

    // Dead aliases are excluded because the detail endpoint serves a stale,
    // inflated count for a renamed repo's old name. They're duplicates of the
    // live repo anyway; if off-board they delist. GitHub-only rows are excluded
    // because detail can only 404 for them; their liveness comes from the content
    // pipeline's GitHub heartbeat instead (see schema.ts).
    const isDue = (s: UnseenSummary) =>
      (s.installs >= POPULAR_INSTALLS || s.lastSeenInApi < weeklyCutoff) &&
      isRefreshHealthy(s) &&
      !isDeadRenamedAlias(s) &&
      !s.isGitHubOnly;
    const readPage = (cursor?: string) =>
      ctx.runQuery(internal.reconcile.listUnseenSummaries, { cursor, cutoff });

    if (args.dryRun) {
      let due = 0;
      let cursor: string | undefined;
      for (;;) {
        const page: Awaited<ReturnType<typeof readPage>> =
          await readPage(cursor);
        const n = page.entries.filter(isDue).length;
        due += n;
        skipped += page.entries.length - n;
        if (page.isDone) break;
        cursor = page.nextCursor;
      }
      console.log(
        `reconcileUnseenSkills DRY RUN: ${due} due (at most ${MAX_REFRESH_PER_RUN} a run), ${skipped} skipped (not due yet, broke, renamed or github-only)`,
      );
      return { due, skipped, refreshed: 0, gone: 0, done: true };
    }

    const page = await readPage(args.cursor);
    const due = page.entries.filter(isDue);
    const batch = due.slice(0, MAX_REFRESH_PER_RUN - attempted);
    // Each gets its installs, a day-pinned snapshot and a lastSeenInApi stamp
    // (which spares it from delisting). Gone rows (404) are left unstamped so the
    // 30-day delist removes them.
    const result = await drainRefreshBatch(ctx, batch, {
      day,
      leaderboard: "reconcile",
    });
    refreshed += result.refreshed;
    gone += result.gone;

    const rateLimited = result.rateLimitedAfter !== undefined;
    if (rateLimited) {
      console.warn(
        `reconcileUnseenSkills rate-limited; resuming in ${result.rateLimitedAfter}s`,
      );
      // The page is read again: what was refreshed has left it. The few that
      // 404ed are tried and counted a second time.
      attempted += result.refreshed + result.gone;
    } else {
      attempted += batch.length;
      skipped += page.entries.length - due.length;
    }

    const more = rateLimited || !page.isDone || batch.length < due.length;
    if (
      more &&
      attempted < MAX_REFRESH_PER_RUN &&
      iteration < RECONCILE_MAX_ITER
    ) {
      await ctx.scheduler.runAfter(
        (result.rateLimitedAfter ?? 0) * 1000,
        internal.reconcile.reconcileUnseenSkills,
        {
          day,
          cutoff,
          cursor: rateLimited ? args.cursor : page.nextCursor,
          iteration: iteration + 1,
          refreshed,
          gone,
          attempted,
          skipped,
        },
      );
      return { due: attempted, skipped, refreshed, gone, done: false };
    }

    if (more) {
      console.warn(
        `reconcileUnseenSkills: stopped after ${attempted} calls with more still due; the next daily run continues from the oldest. Expected for a few days after a stall, otherwise check syncSkills.`,
      );
    }
    console.log(
      `reconcileUnseenSkills: refreshed ${refreshed} of ${attempted} due, gone ${gone}, skipped ${skipped} (not due yet, broke, renamed or github-only)`,
    );
    if (gone >= RECONCILE_GONE_WARN) {
      console.warn(
        `reconcileUnseenSkills: elevated gone=${gone} (>=${RECONCILE_GONE_WARN}). ` +
          `See docs/skill-lifecycle.md "Dead-but-installable skills & the Fix 2 decision"; ` +
          `run devStats:countDeadButInstallable to quantify.`,
      );
    }
    if (refreshed > 0) await revalidateSiteTag("skill-sync");
    await chainTypesenseSync(ctx);
    return { due: attempted, skipped, refreshed, gone, done: true };
  },
});

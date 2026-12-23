/**
 * Review of the sources lib/sourceHold.ts is holding back: the /dev panel's
 * list and its decisions, the automatic release of renamed repos, and the checks
 * the public add flows make.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { assertAdmin } from "./devStats";
import { isBlockedSource } from "./lib/blockedSources";
import { resolveRepoIdentity } from "./lib/github";
import { isGitHubSource, isSameSource } from "./lib/source";
import {
  HOLD_MS,
  findHold,
  holdNewSource,
  sourceVerdict,
} from "./lib/sourceHold";

const LIST_LIMIT = 200;

const verdict = v.union(
  v.literal("allowed"),
  v.literal("held"),
  v.literal("rejected"),
);

/**
 * Sources waiting for a decision, newest first. Holds past HOLD_DAYS are left
 * out: skills.sh stopped listing those, or a sync would have let them in.
 */
const waiting = (ctx: QueryCtx) =>
  ctx.db
    .query("heldSources")
    .withIndex("by_status_heldAt", (q) =>
      q.eq("status", "held").gt("heldAt", Date.now() - HOLD_MS),
    )
    .order("desc");

export const listHeld = query({
  args: {},
  returns: v.object({
    sources: v.array(
      v.object({
        source: v.string(),
        skillId: v.string(),
        installs: v.number(),
        heldAt: v.number(),
      }),
    ),
    hasMore: v.boolean(),
  }),
  handler: async (ctx) => {
    await assertAdmin(ctx);
    const rows = await waiting(ctx).take(LIST_LIMIT + 1);
    return {
      sources: rows
        .slice(0, LIST_LIMIT)
        .map(({ source, skillId, installs, heldAt }) => ({
          source,
          skillId,
          installs,
          heldAt,
        })),
      hasMore: rows.length > LIST_LIMIT,
    };
  },
});

/**
 * Approve (listed by the next daily sync), reject (never listed), or put a
 * decision back to held, which is the panel's undo.
 */
export const decide = mutation({
  args: {
    source: v.string(),
    decision: v.union(
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("held"),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { source, decision }) => {
    await assertAdmin(ctx);
    const row = await findHold(ctx, source);
    if (!row) return null;
    await ctx.db.patch(row._id, {
      status: decision,
      decidedAt: decision === "held" ? undefined : Date.now(),
    });
    return null;
  },
});

export const listWaitingRepos = internalQuery({
  args: {},
  returns: v.array(v.string()),
  handler: async (ctx) =>
    (await waiting(ctx).take(LIST_LIMIT))
      .map((r) => r.source)
      .filter(isGitHubSource),
});

/**
 * Settle a hold when the repo is one we already have under another name:
 * approved if we list it, rejected if that name is blocked.
 */
export const settleRenamed = internalMutation({
  args: { source: v.string(), repoId: v.number() },
  returns: v.boolean(),
  handler: async (ctx, { source, repoId }) => {
    const hold = await findHold(ctx, source);
    if (hold?.status !== "held") return false; // an admin decided meanwhile
    const rows = (
      await ctx.db
        .query("skillSummaries")
        .withIndex("by_repo_skill", (q) => q.eq("githubRepoId", repoId))
        .take(50)
    ).filter((s) => !isSameSource(s.source, source));

    let status: "approved" | "rejected" | null = null;
    if (rows.some((s) => isBlockedSource(s.source))) status = "rejected";
    else {
      for (const row of rows) {
        // Public adds don't make a source known, same as in holdNewSource.
        const skill = await ctx.db.get(row.skillDocId);
        if (skill && !skill.addedBy) {
          status = "approved";
          break;
        }
      }
    }
    if (!status) return false;
    await ctx.db.patch(hold._id, { status, decidedAt: Date.now() });
    console.log(`${source} is another name for ${rows[0].source}: ${status}`);
    return true;
  },
});

/**
 * Chained off the daily sync. Checks every waiting repo each time, because the
 * old name gets its repo id from a weekly job and may not have one yet. A
 * released repo is listed by the next sync.
 */
export const releaseRenamed = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx): Promise<null> => {
    const sources: string[] = await ctx.runQuery(
      internal.heldSources.listWaitingRepos,
      {},
    );
    for (const source of sources) {
      const repo = await resolveRepoIdentity(source);
      if (repo.status === "rate_limited") break; // tomorrow's run retries
      if (repo.status !== "ok") continue;
      await ctx.runMutation(internal.heldSources.settleRenamed, {
        source,
        repoId: repo.repoId,
      });
    }
    return null;
  },
});

/** For adds of a skill skills.sh lists: may start a hold. */
export const checkListedAdd = internalMutation({
  args: { source: v.string(), skillId: v.string(), installs: v.number() },
  returns: verdict,
  handler: (ctx, skill) => holdNewSource(ctx, skill),
});

/** For GitHub-only adds, which have no installs to judge by. */
export const getVerdict = internalQuery({
  args: { source: v.string() },
  returns: verdict,
  handler: (ctx, { source }) => sourceVerdict(ctx, source),
});

/**
 * Review of the sources lib/sourceHold.ts is holding back: the /dev panel's
 * list and its decisions, plus the checks the public add flows make.
 */
import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { assertAdmin } from "./devStats";
import { HOLD_MS, holdNewSource, sourceVerdict } from "./lib/sourceHold";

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
    const rows = await ctx.db
      .query("heldSources")
      .withIndex("by_status_heldAt", (q) =>
        q.eq("status", "held").gt("heldAt", Date.now() - HOLD_MS),
      )
      .order("desc")
      .take(LIST_LIMIT + 1);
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
    const row = await ctx.db
      .query("heldSources")
      .withIndex("by_source", (q) => q.eq("source", source))
      .unique();
    if (!row) return null;
    await ctx.db.patch(row._id, {
      status: decision,
      decidedAt: decision === "held" ? undefined : Date.now(),
    });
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

/**
 * Review of the sources lib/sourceHold.ts is holding back: the /dev panel's
 * list and its two decisions, plus the check the public add flow makes.
 */
import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { assertAdmin } from "./devStats";
import { holdNewSource } from "./lib/sourceHold";

/** Sources waiting for a decision, newest first. */
export const listHeld = query({
  args: {},
  returns: v.array(
    v.object({
      source: v.string(),
      skillId: v.string(),
      installs: v.number(),
      heldAt: v.number(),
    }),
  ),
  handler: async (ctx) => {
    await assertAdmin(ctx);
    const rows = await ctx.db
      .query("heldSources")
      .withIndex("by_status", (q) => q.eq("status", "held"))
      .order("desc")
      .take(200);
    return rows.map(({ source, skillId, installs, heldAt }) => ({
      source,
      skillId,
      installs,
      heldAt,
    }));
  },
});

/** Approve (listed by the next daily sync) or reject (never listed). */
export const decide = mutation({
  args: { source: v.string(), approve: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { source, approve }) => {
    await assertAdmin(ctx);
    const row = await ctx.db
      .query("heldSources")
      .withIndex("by_source", (q) => q.eq("source", source))
      .unique();
    if (!row) return null;
    await ctx.db.patch(row._id, {
      status: approve ? "approved" : "rejected",
      decidedAt: Date.now(),
    });
    return null;
  },
});

/** The public add flow's gate: an action can't call holdNewSource directly. */
export const holdForPublicAdd = internalMutation({
  args: { source: v.string(), skillId: v.string(), installs: v.number() },
  returns: v.boolean(),
  handler: (ctx, skill) => holdNewSource(ctx, skill),
});

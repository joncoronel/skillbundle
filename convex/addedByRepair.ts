/**
 * DELETE ON COMPLETION (plans/011-remove-accounts.md; TODO.md owns the deletion).
 *
 * Moves the ~36 skills added through the old public add page from `addedBy`
 * (a link to a user row) to `publicAdd` (a plain mark), then empties the three
 * account tables. After it, the schema can drop all of them.
 *
 * Run on dev, then production:
 *
 *   npx convex run addedByRepair:markPublicAdds '{}'
 *   npx convex run addedByRepair:deleteAccounts '{}'
 *
 * Done when both report zero on a second run on both deployments.
 */
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

const BATCH = 100;

export const markPublicAdds = internalMutation({
  args: {},
  returns: v.object({ marked: v.number(), more: v.boolean() }),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("skills")
      .withIndex("by_addedBy_leaderboard", (q) => q.gt("addedBy", undefined))
      .take(BATCH);
    for (const row of rows) {
      await ctx.db.patch(row._id, { publicAdd: true, addedBy: undefined });
    }
    return { marked: rows.length, more: rows.length === BATCH };
  },
});

/** Not reversible. Refuses while a skill still points at a user. */
export const deleteAccounts = internalMutation({
  args: {},
  returns: v.object({ deleted: v.number() }),
  handler: async (ctx) => {
    const linked = await ctx.db
      .query("skills")
      .withIndex("by_addedBy_leaderboard", (q) => q.gt("addedBy", undefined))
      .first();
    if (linked) throw new Error("Run addedByRepair:markPublicAdds first.");

    let deleted = 0;
    for (const table of ["bundles", "repoMatchQuota", "users"] as const) {
      for (const row of await ctx.db.query(table).take(1000)) {
        await ctx.db.delete(row._id);
        deleted++;
      }
    }
    return { deleted };
  },
});

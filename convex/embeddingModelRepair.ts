/**
 * DELETE-ON-COMPLETION — one-shot re-embed for the voyage-code-4 → voyage-4-lite
 * switch (Oct 2026). TODO.md "Delete convex/embeddingModelRepair.ts" owns the
 * deletion.
 *
 * voyage-4-lite vectors don't share a space with voyage-code-4 ones, so every
 * stored vector has to be replaced, and so does every cached repo-fingerprint
 * query vector. This queues every skill whose summary has `hasEmbedding` set
 * (delisting deletes the vector and clears that flag, so delisted skills are
 * skipped), clears `repoFingerprintCache`, and starts the normal embedding
 * chain, which rewrites each vector through `writeEmbeddingsBatch`. Skills
 * under the install floor (lib/aiFloor.ts) have their old vector deleted
 * instead.
 *
 * Each step is a mutation that schedules the next one, not a loop inside an
 * action: the summary walk on prod takes longer than the 10-minute action limit
 * (a loop-in-an-action version of the code-3 → code-4 repair died mid-walk).
 * `run` returns immediately; the chain logs "Queued N skills" and "Cleared N
 * fingerprint cache rows" as it finishes each phase. Rows already flagged are
 * skipped, so a rerun after an interruption only pays for what's left.
 *
 * Repo matching returns poor results until the embedding chain finishes: the
 * index holds a mix of both models while it runs. It does ~100 skills/min, so
 * the ~24k floored catalog takes about four hours.
 *
 * Run on prod after deploying the model change:
 *   npx convex run --prod embeddingModelRepair:run
 * Watch progress with `npx convex run --prod skills:embeddingCoverageStats`
 * (`pending` rises while skills are queued, then falls to 0) or the "Embedding
 * backfill complete" log line.
 *
 * Dev has no crons, so it never embeds on its own and still holds code-3
 * vectors. To make local repo matching work, run it there too
 * (`npx convex run embeddingModelRepair:run`).
 *
 * Exit condition: prod reports `pending: 0`. Then delete this file and its
 * TODO.md entry.
 */
import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";

// Each patch rewrites the ~10 KB skills row, so 200 per page keeps a batch at
// ~2 MB of writes, well under the 16 MB mutation limit.
const MARK_PAGE_SIZE = 200;

export const markBatch = internalMutation({
  args: { cursor: v.optional(v.string()), marked: v.number() },
  returns: v.null(),
  handler: async (ctx, { cursor, marked }) => {
    const result = await ctx.db
      .query("skillSummaries")
      .paginate({ numItems: MARK_PAGE_SIZE, cursor: cursor ?? null });
    for (const summary of result.page) {
      // Already flagged means this page was reached by an earlier run: the
      // summary and skill flags are set in the same transaction.
      if (!summary.hasEmbedding || summary.needsEmbedding) continue;
      await ctx.db.patch(summary.skillDocId, { needsEmbedding: true });
      await ctx.db.patch(summary._id, { needsEmbedding: true });
      marked++;
    }
    if (!result.isDone) {
      await ctx.scheduler.runAfter(0, internal.embeddingModelRepair.markBatch, {
        cursor: result.continueCursor,
        marked,
      });
      return null;
    }
    console.log(`Queued ${marked} skills for re-embedding`);
    await ctx.scheduler.runAfter(
      0,
      internal.embeddingModelRepair.clearFingerprintCacheBatch,
      { cleared: 0 },
    );
    return null;
  },
});

export const clearFingerprintCacheBatch = internalMutation({
  args: { cleared: v.number() },
  returns: v.null(),
  handler: async (ctx, { cleared }) => {
    const rows = await ctx.db.query("repoFingerprintCache").take(100);
    for (const row of rows) await ctx.db.delete(row._id);
    if (rows.length > 0) {
      await ctx.scheduler.runAfter(
        0,
        internal.embeddingModelRepair.clearFingerprintCacheBatch,
        { cleared: cleared + rows.length },
      );
      return null;
    }
    console.log(`Cleared ${cleared} fingerprint cache rows`);
    await ctx.scheduler.runAfter(0, internal.skills.embedSkillsBatch, {});
    return null;
  },
});

export const run = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await ctx.scheduler.runAfter(0, internal.embeddingModelRepair.markBatch, {
      marked: 0,
    });
    return null;
  },
});

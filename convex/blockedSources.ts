/**
 * Takes blocked sources (lib/blockedSources.ts) out of the catalog.
 *
 * Run by hand after adding to the list; see that file for the steps. Safe to
 * re-run: it only acts on rows that are still live. Delists rather than
 * deletes, so removing a source from the list brings its skills back on the
 * next sync.
 */
import { v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { isBlockedSource } from "./lib/blockedSources";
import { revalidateSiteTag } from "./lib/revalidate";
import { isGitHubSource } from "./lib/source";

// Summaries are ~1.3 KB, so a page is well inside a query's read limit.
const SCAN_PAGE = 1000;
// delistSkillsBatch reads the ~10 KB skill row and ~12 KB embedding per entry.
const DELIST_BATCH = 100;
// Hand over to a fresh invocation well before the 10-minute action limit.
const RUN_BUDGET_MS = 5 * 60 * 1000;

const entry = v.object({
  summaryId: v.id("skillSummaries"),
  source: v.string(),
  skillId: v.string(),
});

/** Which of these sources are blocked, for skills a browser saved before the
 *  block (src/hooks/use-blocked-sources.ts). Reads nothing from the database. */
export const whichBlocked = query({
  args: { sources: v.array(v.string()) },
  returns: v.array(v.string()),
  handler: async (_ctx, { sources }) => sources.filter(isBlockedSource),
});

/** Live rows from blocked sources. Walks an index that delisting doesn't
 *  touch, so rows can't shift between pages mid-run. */
export const listLivePage = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  returns: v.object({
    entries: v.array(entry),
    withoutId: v.array(v.id("skillSummaries")),
    cursor: v.string(),
    isDone: v.boolean(),
  }),
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query("skillSummaries")
      .withIndex("by_source_skillId")
      .paginate({ numItems: SCAN_PAGE, cursor });
    return {
      entries: page.page
        .filter((s) => !s.isDelisted && isBlockedSource(s.source))
        .map((s) => ({
          summaryId: s._id,
          source: s.source,
          skillId: s.skillId,
        })),
      // Delisted ones too: they are what a new name is compared with.
      withoutId: page.page
        .filter(
          (s) =>
            s.githubRepoId === undefined &&
            isGitHubSource(s.source) &&
            isBlockedSource(s.source),
        )
        .map((s) => s._id),
      cursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});

/** Has the weekly duplicates:resolveRepoIdentities look up their GitHub id, which
 *  is how a blocked repo is recognised under a new name (heldSources.ts).
 *  Delisting takes rows out of that queue. */
export const queueForRepoId = internalMutation({
  args: { ids: v.array(v.id("skillSummaries")) },
  returns: v.null(),
  handler: async (ctx, { ids }) => {
    for (const id of ids) {
      await ctx.db.patch(id, { needsRepoResolution: true });
    }
    return null;
  },
});

/** The probed index is what turns a site into an install command. */
export const dropWellKnownIndexes = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    let removed = 0;
    for (const row of await ctx.db.query("wellKnownIndexes").collect()) {
      if (!isBlockedSource(row.source)) continue;
      await ctx.db.delete(row._id);
      removed++;
    }
    return removed;
  },
});

export const purge = internalAction({
  args: {
    dryRun: v.optional(v.boolean()),
    // Set by the job itself when it continues in a new invocation.
    cursor: v.optional(v.union(v.string(), v.null())),
    skills: v.optional(v.number()),
  },
  returns: v.object({
    done: v.boolean(),
    dryRun: v.boolean(),
    skills: v.number(),
    // Sources seen by this invocation only.
    sources: v.number(),
  }),
  handler: async (
    ctx,
    { dryRun = false, cursor: startCursor = null, skills: before = 0 },
  ): Promise<{
    done: boolean;
    dryRun: boolean;
    skills: number;
    sources: number;
  }> => {
    const deadline = Date.now() + RUN_BUDGET_MS;
    const sources = new Set<string>();
    let cursor: string | null = startCursor;
    let skills = before;

    for (;;) {
      const page: {
        entries: Array<{
          summaryId: Id<"skillSummaries">;
          source: string;
          skillId: string;
        }>;
        withoutId: Id<"skillSummaries">[];
        cursor: string;
        isDone: boolean;
      } = await ctx.runQuery(internal.blockedSources.listLivePage, { cursor });

      for (const e of page.entries) sources.add(e.source);
      skills += page.entries.length;
      if (!dryRun) {
        for (let i = 0; i < page.entries.length; i += DELIST_BATCH) {
          await ctx.runMutation(internal.skills.delistSkillsBatch, {
            entries: page.entries.slice(i, i + DELIST_BATCH),
          });
        }
        if (page.withoutId.length > 0) {
          await ctx.runMutation(internal.blockedSources.queueForRepoId, {
            ids: page.withoutId,
          });
        }
      }
      if (page.isDone) break;
      cursor = page.cursor;

      if (Date.now() > deadline) {
        await ctx.scheduler.runAfter(0, internal.blockedSources.purge, {
          dryRun,
          cursor,
          skills,
        });
        console.log(`blockedSources purge: ${skills} so far, continuing`);
        return { done: false, dryRun, skills, sources: sources.size };
      }
    }

    if (!dryRun) {
      await ctx.runMutation(internal.blockedSources.dropWellKnownIndexes, {});
      // Search is a separate copy. This sweeps out everything just delisted.
      await ctx.scheduler.runAfter(0, internal.typesense.syncCatalog, {});
      // Listing pages. Each skill page was queued by delistSkillsBatch.
      await revalidateSiteTag("skill-sync");
      await revalidateSiteTag("home-popular");
    }
    console.log(
      `blockedSources purge${dryRun ? " (dry run)" : ""}: ${skills} skills.` +
        (dryRun
          ? ""
          : " Once the Typesense sync finishes, run `pnpm purge:production`."),
    );
    return { done: true, dryRun, skills, sources: sources.size };
  },
});

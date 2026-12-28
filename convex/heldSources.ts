/**
 * The sources lib/sourceHold.ts is holding back: the /dev panel's list and its
 * decisions, the check of each new source's GitHub account, and the automatic
 * release of renamed repos.
 */
import { assertNotPaused } from "./lib/syncPaused";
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
import { fetchAccountCreated, resolveRepoIdentity } from "./lib/github";
import { isGitHubSource, isSameSource } from "./lib/source";
import {
  HOLD_MS,
  SAME_DAY_ACCOUNTS,
  SAME_DAY_WINDOW_MS,
  findHold,
} from "./lib/sourceHold";

const LIST_LIMIT = 200;

/**
 * Sources waiting for a decision, newest first, without the batches. Holds past
 * HOLD_DAYS are left out: skills.sh stopped listing those, or a sync would have
 * let them in.
 */
const waiting = (ctx: QueryCtx) =>
  ctx.db
    .query("heldSources")
    .withIndex("by_status_heldAt", (q) =>
      q.eq("status", "held").gt("heldAt", Date.now() - HOLD_MS),
    )
    .order("desc")
    .filter((q) => q.neq(q.field("sameDayBatch"), true));

/** Same-day batches, newest first. However old: no sync lets one in. */
const batches = (ctx: QueryCtx, status: "held" | "rejected") =>
  ctx.db
    .query("heldSources")
    .withIndex("by_sameDayBatch_status_heldAt", (q) =>
      q.eq("sameDayBatch", true).eq("status", status),
    )
    .order("desc")
    .take(LIST_LIMIT + 1);

/** Sources first seen lately whose account was created on `day`. */
const createdOn = async (ctx: QueryCtx, day: string) =>
  (
    await ctx.db
      .query("heldSources")
      .withIndex("by_accountCreated", (q) => q.eq("accountCreated", day))
      .collect()
  ).filter((r) => r.heldAt > Date.now() - SAME_DAY_WINDOW_MS);

export const listHeld = query({
  args: {},
  returns: v.object({
    // Ordinary holds first. Each kind has its own limit, so a big batch can't
    // push the others out.
    sources: v.array(
      v.object({
        source: v.string(),
        skillId: v.string(),
        installs: v.number(),
        heldAt: v.number(),
        accountCreated: v.optional(v.string()),
        accountGone: v.optional(v.boolean()),
        sameDayBatch: v.optional(v.boolean()),
      }),
    ),
    // From the same accounts' day as a batch, but let in before there were enough
    // to notice. Only blocking them takes them down.
    alreadyListed: v.array(
      v.object({ source: v.string(), skillId: v.string() }),
    ),
    hasMore: v.boolean(),
  }),
  handler: async (ctx) => {
    await assertAdmin(ctx);
    const held = await batches(ctx, "held");
    // Hidden batches too, or hiding one would also hide who got in.
    const hidden = await batches(ctx, "rejected");
    const days = new Set(
      [...held, ...hidden].flatMap((r) => r.accountCreated ?? []),
    );
    const alreadyListed = [];
    for (const day of days) {
      for (const row of await createdOn(ctx, day)) {
        // An approved batch member was let in by an admin.
        if (
          row.status === "approved" &&
          !row.sameDayBatch &&
          !isBlockedSource(row.source)
        ) {
          alreadyListed.push({ source: row.source, skillId: row.skillId });
        }
      }
    }
    const lists = [await waiting(ctx).take(LIST_LIMIT + 1), held];
    return {
      sources: lists
        .flatMap((rows) => rows.slice(0, LIST_LIMIT))
        .map((r) => ({
          source: r.source,
          skillId: r.skillId,
          installs: r.installs,
          heldAt: r.heldAt,
          accountCreated: r.accountCreated,
          accountGone: r.accountGone,
          sameDayBatch: r.sameDayBatch,
        })),
      alreadyListed,
      hasMore: lists.some((rows) => rows.length > LIST_LIMIT),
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
    assertNotPaused();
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

/** Skills we have from the same GitHub repo under another name. */
const otherNames = async (ctx: QueryCtx, source: string, repoId: number) =>
  (
    await ctx.db
      .query("skillSummaries")
      .withIndex("by_repo_skill", (q) => q.eq("githubRepoId", repoId))
      .take(50)
  ).filter((s) => !isSameSource(s.source, source));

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
    if (hold.sameDayBatch) return false; // only an admin lets one of these in
    const rows = await otherNames(ctx, source, repoId);

    let status: "approved" | "rejected" | null = null;
    if (rows.some((s) => isBlockedSource(s.source))) status = "rejected";
    else {
      for (const row of rows) {
        // Old public adds don't make a source known, same as in holdNewSource.
        const skill = await ctx.db.get(row.skillDocId);
        if (skill && !skill.publicAdd) {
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
 * Chained off checkAccounts. Checks every waiting repo each time, because the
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

/** Lookups a run, for each status. A normal day has about 20. */
const ACCOUNT_CHECKS = 1000;
const ACCOUNT_CONCURRENCY = 5;

/** GitHub sources whose account hasn't been looked up, popular holds included so
 *  they count towards a batch. */
export const listUncheckedAccounts = internalQuery({
  args: {},
  returns: v.array(v.string()),
  handler: async (ctx) => {
    const since = Date.now() - HOLD_MS;
    const rows = [];
    for (const status of ["unchecked", "held"] as const) {
      rows.push(
        ...(await ctx.db
          .query("heldSources")
          .withIndex("by_status_heldAt", (q) =>
            q.eq("status", status).gt("heldAt", since),
          )
          .take(ACCOUNT_CHECKS)),
      );
    }
    return rows
      .filter(
        (r) => !r.accountCreated && !r.accountGone && isGitHubSource(r.source),
      )
      .map((r) => r.source);
  },
});

/**
 * Decides the looked-up sources together, so a batch is seen whole. `unanswered`
 * are the accounts GitHub gave no date for: while they could still complete a
 * batch, the sources of that day wait for the next run.
 */
export const settleAccounts = internalMutation({
  args: {
    accounts: v.array(
      v.object({
        source: v.string(),
        // Null when the account is gone.
        created: v.union(v.string(), v.null()),
        repoId: v.optional(v.number()),
      }),
    ),
    unanswered: v.array(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { accounts, unanswered }) => {
    const now = Date.now();
    const days = new Set<string>();
    for (const { source, created, repoId } of accounts) {
      const hold = await findHold(ctx, source);
      if (!hold) continue;
      if (created) days.add(created);
      const open = hold.status === "unchecked" || hold.status === "held";
      const renamedBlock =
        open &&
        repoId !== undefined &&
        (await otherNames(ctx, source, repoId)).some((s) =>
          isBlockedSource(s.source),
        );
      await ctx.db.patch(hold._id, {
        ...(created ? { accountCreated: created } : { accountGone: true }),
        ...(renamedBlock
          ? { status: "rejected" as const, decidedAt: now }
          : !created && open && { status: "held" as const }),
      });
    }
    // Dated by an earlier run, and still waiting for that day's other accounts.
    const waitingDays = await ctx.db
      .query("heldSources")
      .withIndex("by_status_heldAt", (q) =>
        q.eq("status", "unchecked").gt("heldAt", now - HOLD_MS),
      )
      .collect();
    for (const row of waitingDays) {
      if (row.accountCreated) days.add(row.accountCreated);
    }

    for (const day of days) {
      const rows = await createdOn(ctx, day);
      const owners = new Set(rows.map((r) => r.source.split("/")[0]));
      if (owners.size >= SAME_DAY_ACCOUNTS) {
        for (const row of rows) {
          if (row.status === "unchecked" || row.status === "held") {
            await ctx.db.patch(row._id, { status: "held", sameDayBatch: true });
          }
        }
        console.warn(
          `Held new sources from ${owners.size} accounts created on ${day}. Review them on /dev.`,
        );
        continue;
      }
      const possible = new Set([...owners, ...unanswered]).size;
      if (possible >= SAME_DAY_ACCOUNTS) continue;
      for (const row of rows) {
        if (row.status === "unchecked") {
          await ctx.db.patch(row._id, { status: "approved", decidedAt: now });
        }
      }
    }
    return null;
  },
});

/**
 * Chained off the daily sync. Looks up the GitHub account and repo id behind each
 * new source, then decides them together. One GitHub can't answer for is tried
 * again tomorrow, and let in after HOLD_DAYS like any other hold.
 */
export const checkAccounts = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx): Promise<null> => {
    const sources: string[] = await ctx.runQuery(
      internal.heldSources.listUncheckedAccounts,
      {},
    );
    const accounts: {
      source: string;
      created: string | null;
      repoId?: number;
    }[] = [];
    const unanswered: string[] = [];
    const queue = sources.values();
    const work = async () => {
      // Shared, so each source is taken once.
      for (const source of queue) {
        const owner = source.split("/")[0];
        const account = await fetchAccountCreated(owner);
        if (account.status === "gone") {
          accounts.push({ source, created: null });
          continue;
        }
        // The id is what gives away a blocked repo under a new name.
        const repo =
          account.status === "ok" ? await resolveRepoIdentity(source) : null;
        if (
          account.status === "unknown" ||
          repo?.status === "rate_limited" ||
          repo?.status === "error"
        ) {
          unanswered.push(owner);
          continue;
        }
        accounts.push({
          source,
          created: account.created,
          ...(repo?.status === "ok" && { repoId: repo.repoId }),
        });
      }
    };
    await Promise.all(Array.from({ length: ACCOUNT_CONCURRENCY }, work));
    await ctx.runMutation(internal.heldSources.settleAccounts, {
      accounts,
      unanswered,
    });
    if (unanswered.length > 0) {
      console.warn(
        `Account check: no answer for ${unanswered.length} of ${sources.length} new sources`,
      );
    }
    // After the batches are known, because it must not release one.
    if (process.env.CRONS_ENABLED === "true") {
      await ctx.scheduler.runAfter(0, internal.heldSources.releaseRenamed, {});
    }
    return null;
  },
});

/**
 * Well-known source index probing.
 *
 * A "well-known" source is a domain (e.g. "open.feishu.cn") that publishes its
 * skills under `/.well-known/skills/index.json` or
 * `/.well-known/agent-skills/index.json`, rather than a GitHub repo. This
 * module answers ONE question per domain: can the `skills` CLI install from it
 * given only the domain, and which skill names would it see?
 *
 * Why it has to ask at all — the command is not derivable from the source
 * string. Reading the CLI's own parser (`skills@1.7.0`, `parseSource`):
 *
 *   - `owner/repo` is GitHub shorthand, so `npx skills add bun.sh/bun` resolves
 *     to `github.com/bun.sh/bun.git` and fails. That is the command the site
 *     pages printed until this module existed.
 *   - A bare `bun.sh` has no slash, so it falls through to "treat as a git
 *     remote" and fails too.
 *   - The well-known branch requires an ABSOLUTE url: `npx skills add
 *     https://bun.sh/docs`. The CLI then tries the index under that url's path
 *     first and the domain root second.
 *
 * We can build `https://{source}` but never the base path, and skills.sh's API
 * returns `installUrl: null` for every well-known skill, so there is nothing to
 * copy either. Probing the root is the only thing left, and it is enough for
 * most of the catalog — measured against production Sep 2026: 20 of 26 domains
 * answer at one of BASE_PATHS, covering 128 of 161 well-known skills. The other
 * six stay silent, which is the point: bun.sh's index is gone entirely and
 * modelscope.cn serves its SPA at every path, so any command we printed for
 * them would fail.
 *
 * Cadence is weekly, not daily. The inputs are a publisher's own index file and
 * the set of domains in the catalog; both change on the order of months, and
 * the source scan is the one expensive part (a full walk of skillSummaries).
 * Run it by hand after adding a site skill rather than waiting a week:
 *   npx convex run wellKnown:refreshWellKnownIndexes
 */
import { v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { isGitHubSource } from "./lib/source";
import { isBlockedSource } from "./lib/blockedSources";
import { probeSource, type ProbeResult } from "./lib/wellKnownProbe";

// How many domains to probe at once. The catalog has ~26; four at a time keeps
// the whole pass inside one action invocation without opening 26 sockets to
// strangers simultaneously.
const PROBE_CONCURRENCY = 4;

// Page size for the source scan. Large enough that the ~16k-row walk is ~16
// queries, small enough to stay well inside a query's read limit.
const SOURCE_SCAN_PAGE = 1_000;

// Results per mutation. One call for the whole run meant a single rejected
// write discarded every other domain's fresh result.
const WRITE_BATCH = 10;

// Wall-clock budget for the probing, well inside Convex's 10-minute action
// limit. Worst case without it: 3 bases x 2 paths x 8s = 48s for a fully dead
// domain, ceil(26/4) waves x 48s = 336s, doubled by the retry = 672s, which
// overruns and loses the whole run. Sources not reached before the deadline
// keep the row they already had, exactly like an unreachable one.
const PROBE_BUDGET_MS = 240_000;

// Ceiling on one `wellKnownSkillNames` call. The catalog holds ~26 well-known
// sources in total, so nothing legitimate comes close.
const MAX_QUERY_SOURCES = 50;

/**
 * One page of the well-known-source walk.
 *
 * There is no index that isolates well-known rows — they are just sources whose
 * owner segment has a dot — so this pages the whole summaries table. That is
 * the reason the job is weekly; see the module header.
 */
export const listWellKnownSourcePage = internalQuery({
  args: { cursor: v.optional(v.string()) },
  returns: v.object({
    sources: v.array(v.string()),
    nextCursor: v.union(v.string(), v.null()),
    isDone: v.boolean(),
  }),
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query("skillSummaries")
      .withIndex("by_source_skillId")
      .paginate({ numItems: SOURCE_SCAN_PAGE, cursor: cursor ?? null });

    const sources = new Set<string>();
    for (const row of page.page) {
      if (row.isDelisted) continue;
      if (isGitHubSource(row.source)) continue;
      // Not probed, so no request goes to a malicious host either.
      if (isBlockedSource(row.source)) continue;
      sources.add(row.source);
    }

    return {
      sources: [...sources],
      nextCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});

/**
 * Write one batch of probe results.
 *
 * `status: "error"` means the probe never got an answer (DNS, TLS, timeout). It
 * leaves an existing row alone, because overwriting it with an empty index
 * would delete every install command for that domain until the next weekly run
 * over one blip. Only "empty" — the domain answered, with nothing usable — is
 * allowed to clear a row.
 */
export const applyWellKnownIndexes = internalMutation({
  args: {
    results: v.array(
      v.object({
        source: v.string(),
        status: v.union(
          v.literal("ok"),
          v.literal("empty"),
          v.literal("error"),
        ),
        basePath: v.union(v.string(), v.null()),
        indexUrl: v.union(v.string(), v.null()),
        skillNames: v.array(v.string()),
      }),
    ),
  },
  returns: v.object({ written: v.number(), kept: v.number() }),
  handler: async (ctx, { results }) => {
    const checkedAt = Date.now();
    let written = 0;
    let kept = 0;

    for (const result of results) {
      const existing = await ctx.db
        .query("wellKnownIndexes")
        .withIndex("by_source", (q) => q.eq("source", result.source))
        .unique();

      if (result.status === "error") {
        // Never written, with or without an existing row. Preserving keeps a
        // live index alive through a blip; skipping the insert keeps a domain
        // we have only ever failed to reach out of the table, so "no row" and
        // "answered with nothing" stay different states.
        kept++;
        continue;
      }

      const fields = {
        source: result.source,
        basePath: result.basePath ?? undefined,
        indexUrl: result.indexUrl,
        skillNames: result.skillNames,
        checkedAt,
      };
      if (existing) await ctx.db.patch(existing._id, fields);
      else await ctx.db.insert("wellKnownIndexes", fields);
      written++;
    }

    return { written, kept };
  },
});

/**
 * Drop rows for sources that are no longer in the catalog, so the table stays
 * readable as "the well-known sources that exist". Separate from the writes
 * above because it runs once per run, after every batch has landed.
 */
export const pruneWellKnownIndexes = internalMutation({
  args: { sources: v.array(v.string()) },
  returns: v.number(),
  handler: async (ctx, { sources }) => {
    const keep = new Set(sources);
    let removed = 0;
    for (const row of await ctx.db.query("wellKnownIndexes").collect()) {
      if (keep.has(row.source)) continue;
      await ctx.db.delete(row._id);
      removed++;
    }
    return removed;
  },
});

export const refreshWellKnownIndexes = internalAction({
  args: {},
  returns: v.object({
    sources: v.number(),
    withIndex: v.number(),
    unreachable: v.number(),
    removed: v.number(),
  }),
  handler: async (
    ctx,
  ): Promise<{
    sources: number;
    withIndex: number;
    unreachable: number;
    removed: number;
  }> => {
    const sources = new Set<string>();
    let cursor: string | undefined = undefined;
    for (;;) {
      const page: {
        sources: string[];
        nextCursor: string | null;
        isDone: boolean;
      } = await ctx.runQuery(internal.wellKnown.listWellKnownSourcePage, {
        cursor,
      });
      for (const source of page.sources) sources.add(source);
      if (page.isDone || page.nextCursor === null) break;
      cursor = page.nextCursor;
    }

    const deadline = Date.now() + PROBE_BUDGET_MS;
    const all: ProbeResult[] = [];

    // A fixed pool pulling off one shared list, rather than fixed chunks: a
    // chunk waits on its slowest domain before the next one starts, and a
    // domain burning the whole timeout is the common case here, not the rare
    // one.
    //
    // Results are written as they accumulate rather than at the end, so a
    // failure late in the run keeps everything that already answered. Workers
    // stop pulling once the budget is spent; an unprobed source is simply not
    // written, which leaves its existing row alone.
    const probeAll = async (list: string[]): Promise<ProbeResult[]> => {
      const queue = [...list];
      const done: ProbeResult[] = [];
      let buffer: ProbeResult[] = [];
      const flush = async () => {
        if (buffer.length === 0) return;
        const batch = buffer;
        buffer = [];
        await ctx.runMutation(internal.wellKnown.applyWellKnownIndexes, {
          results: batch,
        });
      };

      await Promise.all(
        Array.from({ length: PROBE_CONCURRENCY }, async () => {
          for (;;) {
            const source = queue.pop();
            if (source === undefined || Date.now() > deadline) return;
            const result = await probeSource(source);
            done.push(result);
            all.push(result);
            buffer.push(result);
            if (buffer.length >= WRITE_BATCH) await flush();
          }
        }),
      );
      await flush();
      return done;
    };

    const results = await probeAll([...sources]);

    // One retry for the domains that never answered. The job runs weekly and
    // unattended, so a domain that flakes on Sunday is dark for seven days;
    // apifox.com and cdn-cmm-ai-open.chanmama.com each answered on the second
    // ask in production (Sep 2026). Only "error" retries: "empty" is a real
    // answer, and re-asking it would double the requests for nothing.
    const unreachable = results.filter((r) => r.status === "error");
    if (unreachable.length > 0) {
      await probeAll(unreachable.map((r) => r.source));
    }
    const removed: number = await ctx.runMutation(
      internal.wellKnown.pruneWellKnownIndexes,
      { sources: [...sources] },
    );

    // Counted over the retry's answer where there was one, so a domain that
    // failed then succeeded reads as one success.
    const final = new Map(all.map((r) => [r.source, r]));
    for (const r of all) {
      if (r.status !== "error") final.set(r.source, r);
    }
    const settled = [...final.values()];
    return {
      sources: settled.length,
      withIndex: settled.filter((r) => r.status === "ok").length,
      // Probed but never answered. Their stored rows were left as they were,
      // so a non-zero count here is not the same as a loss of coverage.
      unreachable: settled.filter((r) => r.status === "error").length,
      removed,
    };
  },
});

/**
 * What each well-known source can be installed from: the base `npx skills add`
 * takes, and the skill names its index advertises. A source is absent when it
 * serves no index or has never been checked, and absent means "show no
 * command" — every reader treats it that way.
 *
 * Public because the selection bar reads it in the browser; the site pages read it on the server
 * (src/lib/well-known-index.ts) inside their cached server functions. GitHub
 * sources are dropped rather than rejected: a selection holds whatever was
 * ticked, and mixed ones are normal.
 */
export const wellKnownSkillNames = query({
  args: { sources: v.array(v.string()) },
  returns: v.record(
    v.string(),
    v.object({ basePath: v.string(), skills: v.array(v.string()) }),
  ),
  handler: async (ctx, { sources }) => {
    const out: Record<string, { basePath: string; skills: string[] }> = {};
    const distinct = [...new Set(sources)];
    // Bounded so a crafted argument can't turn one websocket message into an
    // unbounded fan-out of indexed reads. Throwing rather than truncating: a
    // dropped source reads back as "publishes no index", so a silent cap would
    // make the UI state something false the day the catalog outgrows it.
    if (distinct.length > MAX_QUERY_SOURCES) {
      throw new Error(
        `wellKnownSkillNames: ${distinct.length} sources exceeds ${MAX_QUERY_SOURCES}; chunk the call`,
      );
    }
    for (const source of distinct) {
      if (isGitHubSource(source) || isBlockedSource(source)) continue;
      const row = await ctx.db
        .query("wellKnownIndexes")
        .withIndex("by_source", (q) => q.eq("source", source))
        .unique();
      if (row?.basePath !== undefined) {
        out[source] = { basePath: row.basePath, skills: row.skillNames };
      }
    }
    return out;
  },
});

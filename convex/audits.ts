/**
 * Security-audit sync.
 *
 * Pulls /api/v1/skills/audit/{source}/{skill} for skills flagged with
 * needsAudit=true, stores the per-provider verdicts in the `skillAudits`
 * table, and denormalizes the worst status onto `skills` + `skillSummaries`
 * so cards can render a badge without a join.
 *
 * Per-skill freshness model (mirrors needsContentFetch):
 *   - upsertSkillsBatch sets needsAudit=true on new + relisted skills
 *   - markStaleContent re-flags rows whose auditFetchedAt > 7 days ago
 *   - fetchAuditBatch drains the queue daily as part of the sync chain
 *   - 404 from API = "no audit yet" → record worstStatus:"unknown",
 *     set auditFetchedAt=now → won't retry for 7 days (natural backoff)
 */

import {
  internalAction,
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { dequal } from "dequal";
import {
  getSkillAudits,
  SkillsApiNotFoundError,
  SkillsApiRateLimitError,
  withTransientRetry,
  type V1AuditEntry,
  type AuditStatus,
  type AuditRiskLevel,
} from "./lib/skillsApi";
import { loadSkillsAuth } from "./lib/skillsAuth";
import type { Id } from "./_generated/dataModel";
import { queueSkillPage } from "./lib/pageRevalidation";

const AUDIT_BATCH_SIZE = 10;
const AUDIT_CHAIN_DELAY_MS = 5_000;

// ---------------------------------------------------------------------------
// Worst-status reduction
// ---------------------------------------------------------------------------

const STATUS_RANK: Record<AuditStatus | "unknown", number> = {
  unknown: 0,
  pass: 1,
  warn: 2,
  fail: 3,
};
const RISK_RANK: Record<AuditRiskLevel, number> = {
  NONE: 0,
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

function reduceWorst(audits: V1AuditEntry[]): {
  worstStatus: string;
  worstRiskLevel?: string;
} {
  if (audits.length === 0) {
    return { worstStatus: "unknown" };
  }
  let worstStatus: AuditStatus | "unknown" = "pass";
  let worstRisk: AuditRiskLevel | undefined;
  for (const a of audits) {
    if (STATUS_RANK[a.status] > STATUS_RANK[worstStatus]) {
      worstStatus = a.status;
    }
    if (a.riskLevel) {
      if (!worstRisk || RISK_RANK[a.riskLevel] > RISK_RANK[worstRisk]) {
        worstRisk = a.riskLevel;
      }
    }
  }
  return { worstStatus, worstRiskLevel: worstRisk };
}

// ---------------------------------------------------------------------------
// Audit-fetch queue (per-skill, drained by the daily chain)
// ---------------------------------------------------------------------------

export const listSkillsNeedingAudit = internalQuery({
  args: { cursor: v.optional(v.string()), limit: v.number() },
  handler: async (ctx, { cursor, limit }) => {
    const result = await ctx.db
      .query("skillSummaries")
      .withIndex("by_needsAudit", (q) => q.eq("needsAudit", true))
      .paginate({ numItems: limit, cursor: cursor ?? null });

    const skills = result.page
      .filter((s) => !s.isDelisted)
      .filter((s) => !s.isDuplicate)
      .map((s) => ({
        skillDocId: s.skillDocId,
        source: s.source,
        skillId: s.skillId,
      }));

    return {
      skills,
      nextCursor: result.continueCursor,
      isDone: result.isDone,
    };
  },
});

export const writeAuditResult = internalMutation({
  args: {
    skillDocId: v.id("skills"),
    source: v.string(),
    skillId: v.string(),
    audits: v.array(
      v.object({
        provider: v.string(),
        slug: v.string(),
        status: v.string(),
        summary: v.string(),
        auditedAt: v.string(),
        riskLevel: v.optional(v.string()),
        categories: v.optional(v.array(v.string())),
      }),
    ),
    worstStatus: v.string(),
    worstRiskLevel: v.optional(v.string()),
  },
  returns: v.object({
    denormChanged: v.boolean(),
    isFirstRecord: v.boolean(),
  }),
  /**
   * Compare-and-skip pattern (mirrors updateDescription's hash-skip):
   *   - audits payload unchanged → just touch fetchedAt on skillAudits and
   *     auditFetchedAt on skill/summary. Skip the heavier rewrite.
   *   - worst-status denormalization unchanged → skip patching the skill +
   *     summary's worstAuditStatus / worstAuditRiskLevel fields. Avoids
   *     spurious reactivity on subscribed components.
   *   - needsAudit and auditFetchedAt always update (they drive the refresh
   *     cycle, must stamp on every successful poll).
   */
  handler: async (ctx, args) => {
    const now = Date.now();
    const existing = await ctx.db
      .query("skillAudits")
      .withIndex("by_source_skillId", (q) =>
        q.eq("source", args.source).eq("skillId", args.skillId),
      )
      .unique();

    // Deep compare via dequal. Catches "audit unchanged" including cases
    // where partners re-stamped auditedAt without changing the verdict (we
    // treat re-stamps as real change events worth recording). Immune to
    // upstream key-order changes and forward-compatible: any new field
    // skills.sh adds is automatically part of the comparison without us
    // needing to update a typed schema. Was previously JSON.stringify which
    // relied on V8's de-facto stable key ordering, not a language-level
    // guarantee.
    const auditsChanged = !existing || !dequal(existing.audits, args.audits);
    const worstStatusChanged =
      !existing || existing.worstStatus !== args.worstStatus;
    const worstRiskChanged =
      !existing || existing.worstRiskLevel !== args.worstRiskLevel;
    const skillAuditsRowChanged =
      auditsChanged || worstStatusChanged || worstRiskChanged;

    // Clear the skill page when what it shows changed: a verdict, a summary,
    // a risk level, a provider added or dropped. NOT a provider re-stamping
    // `auditedAt` under an identical verdict, which happens most days and is
    // what made the Aug 2026 shared "skill-audit" tag fire daily. The page's
    // own weekly expiry picks up a newer audit date.
    const withoutDates = (audits: typeof args.audits) =>
      audits.map((audit) => ({ ...audit, auditedAt: "" }));
    if (
      !existing ||
      worstStatusChanged ||
      worstRiskChanged ||
      !dequal(withoutDates(existing.audits), withoutDates(args.audits))
    ) {
      await queueSkillPage(ctx, args.source, args.skillId);
    }

    if (existing) {
      if (skillAuditsRowChanged) {
        await ctx.db.patch(existing._id, {
          audits: args.audits,
          worstStatus: args.worstStatus,
          worstRiskLevel: args.worstRiskLevel,
          fetchedAt: now,
          // Preserve the verdict we are about to overwrite, but only when the
          // verdict itself moved. `skillAuditsRowChanged` is also true for a
          // provider re-stamping `auditedAt` with an identical verdict, and
          // capturing on that would leave previousWorstStatus === worstStatus,
          // which reads as a change to anything downstream and would fire an
          // alert for nothing happening.
          ...(worstStatusChanged && {
            previousWorstStatus: existing.worstStatus,
            previousWorstRiskLevel: existing.worstRiskLevel,
            worstStatusChangedAt: now,
          }),
        });
      } else {
        // Nothing moved — just stamp the poll time so we know we checked.
        await ctx.db.patch(existing._id, { fetchedAt: now });
      }
    } else {
      await ctx.db.insert("skillAudits", {
        skillDocId: args.skillDocId,
        source: args.source,
        skillId: args.skillId,
        audits: args.audits,
        worstStatus: args.worstStatus,
        worstRiskLevel: args.worstRiskLevel,
        fetchedAt: now,
      });
    }

    // Denormalized worst-status on skill/summary drives the audit badge.
    // Patch only if the rolled-up signals changed; otherwise the badge
    // would re-render on every weekly poll for no reason.
    const denormChanged = worstStatusChanged || worstRiskChanged;
    if (denormChanged) {
      await ctx.db.patch(args.skillDocId, {
        worstAuditStatus: args.worstStatus,
        worstAuditRiskLevel: args.worstRiskLevel,
      });
    }

    // Refresh-cycle bookkeeping always updates — needsAudit clears the
    // queue entry and auditFetchedAt stamps the 7-day refresh window.
    await ctx.db.patch(args.skillDocId, {
      needsAudit: false,
      auditFetchedAt: now,
    });

    const summary = await ctx.db
      .query("skillSummaries")
      .withIndex("by_source_skillId", (q) =>
        q.eq("source", args.source).eq("skillId", args.skillId),
      )
      .unique();
    if (summary) {
      if (denormChanged) {
        await ctx.db.patch(summary._id, {
          worstAuditStatus: args.worstStatus,
          worstAuditRiskLevel: args.worstRiskLevel,
        });
      }
      await ctx.db.patch(summary._id, {
        needsAudit: false,
        auditFetchedAt: now,
      });
    }

    // Reported so the chain can log how many verdicts actually moved this run.
    // Diagnostic only since Sep 2026: this used to gate a "skill-content" ping
    // for the OG card's audit badge, and the card no longer shows a verdict. No
    // cached surface reads `worstAuditStatus` / `worstAuditRiskLevel` off the
    // skill row; the Security tab reads `loadAudits`, which expires daily.
    //
    // `isFirstRecord` distinguishes "this verdict moved" from "we had never
    // recorded one". Every *Changed flag above is `!existing || ...`, so a first
    // write reports denormChanged: true even when nothing a reader can see
    // differs. The 404 caller uses this to keep an invisible absent -> "unknown"
    // transition out of the count; the success caller deliberately does not,
    // because a first audit coming back fail/warn is a real new verdict.
    return { denormChanged, isFirstRecord: !existing };
  },
});

export const fetchAuditBatch = internalAction({
  // `denormChanges` accumulates across the self-chaining recursion so the
  // terminal's drained log can report how many audit verdicts moved this run.
  // Kept as an arg even though nothing gates on it now: batches already sitting
  // in the scheduler carry it, and dropping it from the validator would fail
  // them on the first run after deploy.
  args: {
    cursor: v.optional(v.string()),
    denormChanges: v.optional(v.number()),
  },
  handler: async (ctx, { cursor, denormChanges = 0 }): Promise<void> => {
    let denormChangeCount = denormChanges;
    const result: {
      skills: Array<{
        skillDocId: Id<"skills">;
        source: string;
        skillId: string;
      }>;
      nextCursor: string;
      isDone: boolean;
    } = await ctx.runQuery(internal.audits.listSkillsNeedingAudit, {
      cursor: cursor ?? undefined,
      limit: AUDIT_BATCH_SIZE,
    });

    if (result.skills.length > 0) {
      const auth = await loadSkillsAuth(ctx);
      let rateLimited: SkillsApiRateLimitError | null = null;
      // Per-batch counters for the summary log at the end. Gives at-a-glance
      // visibility into whether class-3 errors (non-429, non-404) are a
      // recurring problem at scale; no per-skill log spam needed.
      let okCount = 0;
      let unknownCount = 0;
      let errorCount = 0;

      await Promise.all(
        result.skills.map(async (s) => {
          if (rateLimited) return;
          const id = `${s.source}/${s.skillId}`;
          try {
            // Inline retry absorbs flaky 5xx / network blips so a single
            // upstream hiccup doesn't shove the row into 7-day refresh
            // limbo. Rate-limit and 404 still bubble up unchanged.
            const response = await withTransientRetry(() =>
              getSkillAudits(auth, s.source, s.skillId),
            );
            const audits = response.audits ?? [];
            const { worstStatus, worstRiskLevel } = reduceWorst(audits);
            const { denormChanged } = await ctx.runMutation(
              internal.audits.writeAuditResult,
              {
                skillDocId: s.skillDocId,
                source: s.source,
                skillId: s.skillId,
                audits,
                worstStatus,
                worstRiskLevel,
              },
            );
            if (denormChanged) denormChangeCount++;
            okCount++;
          } catch (e) {
            if (e instanceof SkillsApiRateLimitError) {
              rateLimited = e;
              return;
            }
            if (e instanceof SkillsApiNotFoundError) {
              // No audit yet — record empty + unknown. auditFetchedAt gets
              // set inside writeAuditResult, so the 7-day refresh window
              // applies and we won't immediately re-fetch.
              //
              // Counts toward the drained log, with one exclusion the success
              // arm doesn't need (below). A row going fail/warn -> unknown IS a
              // denorm move (writeAuditResult patches it): the verdict was
              // withdrawn upstream.
              const { denormChanged, isFirstRecord } = await ctx.runMutation(
                internal.audits.writeAuditResult,
                {
                  skillDocId: s.skillDocId,
                  source: s.source,
                  skillId: s.skillId,
                  audits: [],
                  worstStatus: "unknown",
                },
              );
              // Not `isFirstRecord`: a never-audited row 404ing writes
              // "unknown" over an absent field, and the bundle register's
              // `AuditCell` renders the same "Not audited" dash for either, so
              // nothing visible moved. New skills arrive daily, so counting
              // them would inflate the verdict-change figure every day.
              if (denormChanged && !isFirstRecord) denormChangeCount++;
              unknownCount++;
              return;
            }
            console.error(`Audit fetch failed for ${id}:`, e);
            errorCount++;
          }
        }),
      );

      if (errorCount > 0) {
        console.warn(
          `Audit batch summary: ${okCount} ok, ${unknownCount} unknown, ${errorCount} error`,
        );
      }

      if (rateLimited) {
        const retryAfter = (rateLimited as SkillsApiRateLimitError)
          .retryAfterSeconds;
        console.warn(`Audits rate limited; resuming in ${retryAfter}s`);
        await ctx.scheduler.runAfter(
          retryAfter * 1000,
          internal.audits.fetchAuditBatch,
          { cursor, denormChanges: denormChangeCount },
        );
        return;
      }
    }

    if (!result.isDone) {
      await ctx.scheduler.runAfter(
        AUDIT_CHAIN_DELAY_MS,
        internal.audits.fetchAuditBatch,
        { cursor: result.nextCursor, denormChanges: denormChangeCount },
      );
    } else {
      console.log(
        `Audit fetch chain drained (${denormChangeCount} verdict change(s))`,
      );
      // No site ping. This terminal used to expire "skill-content" when a
      // verdict moved, for the OG card's audit badge. The card no longer shows
      // one and nothing else cached under that tag reads the verdict (Sep
      // 2026), so expiring it would rebuild every visited skill page for no
      // visible change. The Security tab's `loadAudits` expires daily instead.
    }
  },
});

// Manual entry point for the cron / one-shot runs.
export const syncAudits = internalAction({
  args: {},
  handler: async (ctx) => {
    await ctx.scheduler.runAfter(0, internal.audits.fetchAuditBatch, {});
  },
});

// ---------------------------------------------------------------------------
// Public queries
// ---------------------------------------------------------------------------

/** Per-provider audit breakdown for a single skill, used on the detail page. */
export const getBySourceAndSkillId = query({
  args: { source: v.string(), skillId: v.string() },
  handler: async (ctx, { source, skillId }) => {
    return await ctx.db
      .query("skillAudits")
      .withIndex("by_source_skillId", (q) =>
        q.eq("source", source).eq("skillId", skillId),
      )
      .unique();
  },
});

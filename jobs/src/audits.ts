import { dequal } from "dequal";
import { NonRetryableError } from "cloudflare:workflows";
import {
  getSkillAudits,
  SkillsApiAuthError,
  SkillsApiNotFoundError,
  SkillsApiRateLimitError,
  withTransientRetry,
  type AuditRiskLevel,
  type AuditStatus,
  type SkillsAuth,
  type V1AuditEntry,
} from "../../convex/lib/skillsApi";
import type { Env } from "./env";
import { queuePages } from "./queue-pages";
import { eachOf } from "./steps";

export const AUDITS_PER_STEP = 100;
const CONCURRENCY = 5;
const REFRESH_AFTER_MS = 7 * 86_400_000;

// From best to worst.
const STATUSES: AuditStatus[] = ["pass", "warn", "fail"];
const RISKS: AuditRiskLevel[] = ["NONE", "LOW", "MEDIUM", "HIGH", "CRITICAL"];

/** The worst verdict of all the providers. "unknown" when none has looked. */
export function worstOf(audits: V1AuditEntry[]): {
  status: AuditStatus | "unknown";
  risk: AuditRiskLevel | null;
} {
  if (audits.length === 0) return { status: "unknown", risk: null };
  const status = Math.max(0, ...audits.map((a) => STATUSES.indexOf(a.status)));
  const risk = Math.max(
    ...audits.map((a) => (a.riskLevel ? RISKS.indexOf(a.riskLevel) : -1)),
  );
  return { status: STATUSES[status]!, risk: RISKS[risk] ?? null };
}

/** Skills not checked for a week, and new ones. In random order (steps.ts). A
 *  duplicate has the verdict of the skill it copies. */
export async function listAuditsDue(env: Env, now: number): Promise<number[]> {
  const { results } = await env.DB.prepare(
    `SELECT id FROM skills
     WHERE is_delisted = 0 AND is_duplicate = 0
       AND (needs_audit = 1 OR coalesce(audit_fetched_at, 0) < ?1)
     ORDER BY random()`,
  )
    .bind(now - REFRESH_AFTER_MS)
    .all<{ id: number }>();
  return results.map((r) => r.id);
}

export type AuditResult = {
  checked: number;
  /** The worst verdict of an already checked skill moved. */
  changed: number;
  /** No answer. Due again tomorrow. */
  unanswered: number;
};

type Row = {
  id: number;
  source: string;
  skill_id: string;
  worst_audit_status: string | null;
  worst_audit_risk_level: string | null;
  audits: string | null;
};

/** Fetches the security verdicts of these skills. The port of convex/audits.ts.
 *  `since` is when the list was made: one checked after that is skipped. */
export async function fetchAudits(
  env: Env,
  ids: number[],
  since: number,
): Promise<AuditResult & { waitSeconds?: number }> {
  const { results: rows } = await env.DB.prepare(
    `SELECT s.id, s.source, s.skill_id, s.worst_audit_status,
            s.worst_audit_risk_level, a.audits
     FROM json_each(?1) j
     CROSS JOIN skills s ON s.id = j.value
     LEFT JOIN skill_audits a ON a.skill = s.id
     WHERE s.is_delisted = 0 AND coalesce(s.audit_fetched_at, 0) < ?2`,
  )
    .bind(JSON.stringify(ids), since)
    .all<Row>();

  const auth: SkillsAuth = { oidcToken: null, apiKey: env.SKILLS_SH_API_KEY };
  const fetched: { row: Row; audits: V1AuditEntry[] }[] = [];
  let unanswered = 0;
  let waitSeconds: number | undefined;
  let refused: SkillsApiAuthError | undefined;
  await eachOf(rows, CONCURRENCY, async (row) => {
    if (waitSeconds !== undefined || refused) return;
    try {
      const { audits } = await withTransientRetry(() =>
        getSkillAudits(auth, row.source, row.skill_id),
      );
      fetched.push({ row, audits: audits ?? [] });
    } catch (e) {
      if (e instanceof SkillsApiRateLimitError) {
        waitSeconds = Math.max(waitSeconds ?? 0, e.retryAfterSeconds);
      } else if (e instanceof SkillsApiAuthError) {
        refused = e;
      } else if (e instanceof SkillsApiNotFoundError) {
        // Nobody has audited it yet, or the verdict was withdrawn.
        fetched.push({ row, audits: [] });
      } else {
        unanswered++;
        console.error(`No audit for ${row.source}/${row.skill_id}`, e);
      }
    }
  });

  const changed = await saveAudits(env, fetched);
  if (refused) throw new NonRetryableError(refused.message);
  return { checked: fetched.length, changed, unanswered, waitSeconds };
}

async function saveAudits(
  env: Env,
  fetched: { row: Row; audits: V1AuditEntry[] }[],
): Promise<number> {
  const now = Date.now();
  const verdicts: { id: number; audits: string; moved: number }[] = [];
  const checked: { id: number; status: string; risk: string | null }[] = [];
  const pages: Row[] = [];
  let changed = 0;
  for (const { row, audits } of fetched) {
    const { status, risk } = worstOf(audits);
    checked.push({ id: row.id, status, risk });
    const old = row.audits && (JSON.parse(row.audits) as V1AuditEntry[]);
    const isFirst = old === null;
    const statusMoved = row.worst_audit_status !== status;
    if (!isFirst && (statusMoved || row.worst_audit_risk_level !== risk)) {
      changed++;
    }
    if (isFirst || !dequal(old, audits)) {
      verdicts.push({
        id: row.id,
        audits: JSON.stringify(audits),
        moved: Number(!isFirst && statusMoved),
      });
    }
    // Not for a new date on the same verdict. Providers restamp those most days,
    // and the page picks it up when it expires.
    if (isFirst || !dequal(old && undated(old), undated(audits))) {
      pages.push(row);
    }
  }
  await env.DB.batch([
    // Before the update of `skills`, which still has the verdict to keep.
    env.DB.prepare(
      `INSERT INTO skill_audits (skill, audits)
       SELECT value ->> 'id', value ->> 'audits' FROM json_each(?1) WHERE true
       ON CONFLICT (skill) DO UPDATE SET audits = excluded.audits`,
    ).bind(JSON.stringify(verdicts)),
    env.DB.prepare(
      `UPDATE skill_audits
       SET previous_worst_status = s.worst_audit_status,
           previous_worst_risk_level = s.worst_audit_risk_level,
           worst_status_changed_at = ?2
       FROM json_each(?1) j JOIN skills s ON s.id = j.value ->> 'id'
       WHERE skill_audits.skill = s.id AND j.value ->> 'moved' = 1`,
    ).bind(JSON.stringify(verdicts), now),
    env.DB.prepare(
      `UPDATE skills
       SET worst_audit_status = j.value ->> 'status',
           worst_audit_risk_level = j.value ->> 'risk',
           needs_audit = 0, audit_fetched_at = ?2
       FROM json_each(?1) j WHERE skills.id = j.value ->> 'id'`,
    ).bind(JSON.stringify(checked), now),
    queuePages(env.DB, pages, now),
  ]);
  return changed;
}

const undated = (audits: V1AuditEntry[]) =>
  audits.map((a) => ({ ...a, auditedAt: "" }));

import { isBlockedSource } from "@convex/lib/blockedSources";
import { HOLD_MS, SAME_DAY_WINDOW_MS } from "@convex/lib/sourceHold";
import type { Database } from "./database";

/** What /dev shows and does, on D1. Only src/server/admin/api.ts may call this: it
 *  checks for the admin. */

const DAY_MS = 86_400_000;
/** A run takes a few hours. One that never said it ended by then was cut off. */
const RUN_LIMIT_MS = 12 * 3_600_000;
const LIST_LIMIT = 200;

export type Health = {
  skills: number;
  listed: number;
  delisted: number;
  /** Files that failed to download last time. */
  contentErrors: number;
  waitingForFile: number;
  /** Looked for three times without finding a SKILL.md. */
  noFile: number;
  waitingForAudit: number;
  waitingForCategories: number;
  waitingForVector: number;
  /** Healthy, but skills.sh hasn't listed or answered for them in 14 days. */
  dropped: number;
};

export type LastSync = {
  state: "running" | "done" | "stopped";
  startedAt: number;
  finishedAt?: number;
  /** Parts that gave up. */
  failed: string[];
  /** Skills seen on the leaderboard, and refreshed off it. */
  synced?: number;
  refreshed?: number;
};

export type HeldSource = {
  source: string;
  skillId: string;
  installs: number;
  heldAt: number;
  accountCreated: string | null;
  accountGone: boolean;
  sameDayBatch: boolean;
};

export type AdminOverview = {
  health: Health;
  lastSync: LastSync | null;
  held: HeldSource[];
  /** From the same accounts' day as a batch, but let in before there were enough to
   *  notice. Only blocking them takes them down. */
  alreadyListed: { source: string; skillId: string }[];
  hasMore: boolean;
};

export async function getAdminOverview(
  db: Database,
  now = Date.now(),
): Promise<AdminOverview> {
  const [health, lastSync, held] = await Promise.all([
    getHealth(db, now),
    getLastSync(db, now),
    listHeld(db, now),
  ]);
  return { health, lastSync, ...held };
}

async function getHealth(db: Database, now: number): Promise<Health> {
  // Reads every row, which only an admin opening the page causes.
  const row = await db
    .prepare(
      `SELECT count(*) AS skills,
              sum(is_delisted = 0) AS listed,
              sum(is_delisted) AS delisted,
              sum(is_delisted = 0 AND has_content_fetch_error) AS contentErrors,
              sum(is_delisted = 0
                AND (needs_discovery OR needs_content_fetch)) AS waitingForFile,
              sum(is_delisted = 0 AND is_github_only = 0
                AND discovery_fail_count >= 3) AS noFile,
              sum(is_delisted = 0 AND needs_audit) AS waitingForAudit,
              sum(is_delisted = 0 AND needs_tagging) AS waitingForCategories,
              sum(is_delisted = 0 AND needs_embedding) AS waitingForVector,
              sum(is_delisted = 0 AND is_github_only = 0
                AND last_seen_at < ?1 AND has_content_fetch_error = 0
                AND discovery_fail_count < 3
                AND (skill_md_url <> '' OR instr(source, '/') = 0)
                AND (repo_live_name IS NULL
                  OR lower(repo_live_name) = lower(source))) AS dropped
       FROM skills`,
    )
    .bind(now - 14 * DAY_MS)
    .first<Record<keyof Health, number | null>>();
  return Object.fromEntries(
    Object.entries(row ?? {}).map(([key, n]) => [key, n ?? 0]),
  ) as Health;
}

/** What DailySync saved about its latest run (jobs/src/daily-sync.ts). */
async function getLastSync(
  db: Database,
  now: number,
): Promise<LastSync | null> {
  const row = await db
    .prepare("SELECT value FROM app_state WHERE key = 'daily-sync'")
    .first<{ value: string }>();
  if (!row) return null;
  const run = JSON.parse(row.value) as Omit<LastSync, "state">;
  const state = run.finishedAt
    ? "done"
    : now - run.startedAt < RUN_LIMIT_MS
      ? "running"
      : "stopped";
  return { ...run, failed: run.failed ?? [], state };
}

/**
 * Sources waiting for a decision, newest first: ordinary holds, then same-day batches.
 * Each kind has its own limit, so a big batch can't push the others out. An ordinary
 * hold past its days is left out: skills.sh stopped listing it, or a sync would have
 * let it in. No sync ever lets a batch in, however old.
 */
async function listHeld(db: Database, now: number) {
  type Row = Omit<HeldSource, "accountGone" | "sameDayBatch"> & {
    accountGone: number;
    sameDayBatch: number;
  };
  const list = async (where: string, ...values: number[]) =>
    (
      await db
        .prepare(
          `SELECT source, skill_id AS skillId, installs, held_at AS heldAt,
                  account_created AS accountCreated, account_gone AS accountGone,
                  same_day_batch AS sameDayBatch
           FROM held_sources WHERE status = 'held' AND ${where}
           ORDER BY held_at DESC, source LIMIT ${LIST_LIMIT + 1}`,
        )
        .bind(...values)
        .all<Row>()
    ).results;
  const [waiting, batches, { results: listed }] = await Promise.all([
    list("same_day_batch = 0 AND held_at > ?1", now - HOLD_MS),
    list("same_day_batch = 1"),
    // Hidden batches count too, or hiding one would also hide who got in. An approved
    // member of a batch was let in by an admin.
    db
      .prepare(
        `SELECT source, skill_id AS skillId FROM held_sources
         WHERE status = 'approved' AND same_day_batch = 0 AND held_at > ?1
           AND account_created IN (
             SELECT account_created FROM held_sources
             WHERE same_day_batch = 1 AND status IN ('held', 'rejected'))
         ORDER BY source`,
      )
      .bind(now - SAME_DAY_WINDOW_MS)
      .all<{ source: string; skillId: string }>(),
  ]);
  return {
    held: [waiting, batches]
      .flatMap((rows) => rows.slice(0, LIST_LIMIT))
      .map((row) => ({
        ...row,
        accountGone: row.accountGone === 1,
        sameDayBatch: row.sameDayBatch === 1,
      })),
    alreadyListed: listed.filter((s) => !isBlockedSource(s.source)),
    hasMore: waiting.length > LIST_LIMIT || batches.length > LIST_LIMIT,
  };
}

/** "held" is the panel's undo. */
export type Decision = "approved" | "rejected" | "held";
export const isDecision = (v: unknown): v is Decision =>
  v === "approved" || v === "rejected" || v === "held";

/** The next daily sync lists an approved source. False when there is no such source. */
export async function decideHeldSource(
  db: Database,
  source: string,
  decision: Decision,
  now = Date.now(),
): Promise<boolean> {
  const { results } = await db
    .prepare(
      `UPDATE held_sources SET status = ?2, decided_at = ?3
       WHERE source = lower(?1) RETURNING source`,
    )
    .bind(source, decision, decision === "held" ? null : now)
    .all();
  return results.length > 0;
}

import { isBlockedSource } from "@shared/blockedSources";
import { HOLD_MS, SAME_DAY_WINDOW_MS } from "@shared/sourceHold";
import type { Database } from "./database";
import { REFRESHABLE } from "./refreshable";
import { listWaiting, type RequestedRepo } from "./skill-requests";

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

/** What DailySync saves about its latest run (jobs/src/daily-sync.ts): when it starts,
 *  and again when it ends. */
export type SavedRun = {
  /** The Workflow instance. */
  id: string;
  startedAt: number;
  end?: {
    at: number;
    /** Parts that gave up. */
    failed: string[];
    /** Skills seen on the leaderboard, and looked up one by one. */
    synced: number;
    refreshed: number;
  };
};
export type LastSync = SavedRun & { state: "running" | "done" | "stopped" };

/** The jobs Worker's DailySync Workflow, as far as it is used here. */
export interface SyncRuns {
  create(options: { id: string }): Promise<unknown>;
  get(id: string): Promise<{ status(): Promise<{ status: string }> }>;
}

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
  /** Repos people asked for on /add. */
  requested: RequestedRepo[];
  held: HeldSource[];
  /** From the same accounts' day as a batch, but let in before there were enough to
   *  notice. Only blocking them takes them down. */
  alreadyListed: { source: string; skillId: string }[];
  hasMore: boolean;
};

export async function getAdminOverview(
  db: Database,
  runs: SyncRuns | undefined,
  now = Date.now(),
): Promise<AdminOverview> {
  const [health, lastSync, held, requested] = await Promise.all([
    getHealth(db, now),
    getLastSync(db, runs, now),
    listHeld(db, now),
    listWaiting(db),
  ]);
  return { health, lastSync, requested, ...held };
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
              sum(is_delisted = 0 AND is_duplicate = 0
                AND needs_audit) AS waitingForAudit,
              sum(is_delisted = 0 AND needs_tagging) AS waitingForCategories,
              sum(is_delisted = 0 AND needs_embedding) AS waitingForVector,
              sum(last_seen_at < ?1 AND ${REFRESHABLE}) AS dropped
       FROM skills`,
    )
    .bind(now - 14 * DAY_MS)
    .first<Record<keyof Health, number | null>>();
  return Object.fromEntries(
    Object.entries(row ?? {}).map(([key, n]) => [key, n ?? 0]),
  ) as Health;
}

export async function getLastSync(
  db: Database,
  /** None on the local catalog. */
  runs: SyncRuns | undefined,
  now = Date.now(),
): Promise<LastSync | null> {
  const row = await db
    .prepare("SELECT value FROM app_state WHERE key = 'daily-sync'")
    .first<{ value: string }>();
  if (!row) return null;
  const run = JSON.parse(row.value) as SavedRun;
  if (run.end) return { ...run, state: "done" };
  return {
    ...run,
    state: (await isOver(run, runs, now)) ? "stopped" : "running",
  };
}

/** A run that crashed or was stopped by hand never saved its end. */
async function isOver(run: SavedRun, runs: SyncRuns | undefined, now: number) {
  if (!runs) return now - run.startedAt > RUN_LIMIT_MS;
  try {
    const { status } = await (await runs.get(run.id)).status();
    return ["errored", "terminated", "complete"].includes(status);
  } catch (e) {
    console.warn("admin: could not ask how the sync is doing", String(e));
    return now - run.startedAt > RUN_LIMIT_MS;
  }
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

export type Decision = "approved" | "rejected";
export const isDecision = (v: unknown): v is Decision =>
  v === "approved" || v === "rejected";

/**
 * The next daily sync lists an approved source. Only a source that is still waiting can
 * be decided, and only the decision being undone can be undone: a sync or another tab may
 * have changed it since the page loaded. False when nothing was changed.
 */
export async function decideHeldSource(
  db: Database,
  source: string,
  decision: Decision,
  { undo = false, now = Date.now() } = {},
): Promise<boolean> {
  const [from, to] = undo ? [decision, "held"] : ["held", decision];
  const { results } = await db
    .prepare(
      `UPDATE held_sources SET status = ?3, decided_at = ?4
       WHERE source = lower(?1) AND status = ?2 RETURNING source`,
    )
    .bind(source, from, to, undo ? null : now)
    .all();
  return results.length > 0;
}

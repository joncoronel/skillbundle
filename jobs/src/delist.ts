import { isBlockedSource } from "../../convex/lib/blockedSources";
import { skillPageTag } from "../../src/lib/cache-tags";
import type { Env } from "./env";

const DAY_MS = 86_400_000;
/** A skill leaves the catalog after this long without any feed listing it and
 *  without the refresh finding it on skills.sh. */
const DELIST_AFTER_MS = 30 * DAY_MS;
const DELIST_BATCH = 500;
/** Vectorize refuses more ids than this in one call (error 40007). Its docs don't
 *  say so; tried on staging on Dec 26 2026. */
const MAX_VECTOR_IDS = 100;

type Row = { id: number; source: string; skill_id: string };

/** What the refresh couldn't settle, so it isn't taken for gone. */
export type Unsettled = {
  /** The refresh reached its limit, and asked for nothing seen after this. */
  askedUpTo: number | null;
  /** Skills skills.sh gave no answer for. */
  failedIds: number[];
};

/** Delists the skills unseen for longest. Call it until it returns 0. */
export async function delistUnseen(
  env: Env,
  now: number,
  { askedUpTo, failedIds }: Unsettled,
): Promise<number> {
  const cutoff = Math.min(now - DELIST_AFTER_MS, askedUpTo ?? Infinity);
  const { results } = await env.DB.prepare(
    `SELECT id, source, skill_id FROM skills
     WHERE is_delisted = 0 AND last_seen_at < ?1
       AND id NOT IN (SELECT value FROM json_each(?3))
     ORDER BY last_seen_at, id LIMIT ?2`,
  )
    .bind(cutoff, DELIST_BATCH, JSON.stringify(failedIds))
    .all<Row>();
  await delist(env, results, now);
  return results.length;
}

/**
 * Takes down what the catalog still lists from blocked sources
 * (convex/lib/blockedSources.ts). Runs every day, so blocking a source is only
 * adding it to that list and deploying. Call it until it returns 0.
 */
export async function delistBlocked(env: Env, now: number): Promise<number> {
  const { results: sources } = await env.DB.prepare(
    `SELECT DISTINCT source FROM skills
     UNION SELECT source FROM well_known_indexes`,
  ).all<{ source: string }>();
  const blocked = JSON.stringify(
    sources.map((s) => s.source).filter(isBlockedSource),
  );
  if (blocked === "[]") return 0;

  // The index is what turns a site into an install command.
  await env.DB.prepare(
    `DELETE FROM well_known_indexes
     WHERE source IN (SELECT value FROM json_each(?1))`,
  )
    .bind(blocked)
    .run();
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.source, s.skill_id FROM json_each(?1) j
     CROSS JOIN skills s ON s.source = j.value
     WHERE s.is_delisted = 0 LIMIT ?2`,
  )
    .bind(blocked, DELIST_BATCH)
    .all<Row>();
  await delist(env, results, now);
  // A blocked repo is recognised under a new name by its GitHub id, so the weekly
  // lookup needs the ones without. Delisting took them out of its queue.
  await env.DB.prepare(
    `UPDATE skills SET needs_repo_resolution = 1
     WHERE source IN (SELECT value FROM json_each(?1))
       AND instr(source, '/') > 0
       AND github_repo_id IS NULL AND needs_repo_resolution = 0`,
  )
    .bind(blocked)
    .run();
  return results.length;
}

/**
 * Hides skills without deleting them, so one that comes back keeps its history.
 * They leave every work queue, or a queue would hand them out forever.
 *
 * Vectors go first: if the database write then fails, the retry finds the same
 * skills and deletes again. The other way round would leave vectors behind.
 */
async function delist(env: Env, rows: Row[], now: number): Promise<void> {
  if (rows.length === 0) return;
  const ids = rows.map((r) => String(r.id));
  for (let i = 0; i < ids.length; i += MAX_VECTOR_IDS) {
    await env.VECTORS.deleteByIds(ids.slice(i, i + MAX_VECTOR_IDS));
  }
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE skills
       SET is_delisted = 1, has_embedding = 0,
           needs_discovery = 0, needs_content_fetch = 0, needs_audit = 0,
           needs_embedding = 0, needs_tagging = 0, needs_repo_resolution = 0,
           trending_rank = NULL, trending_installs = NULL,
           hot_rank = NULL, hot_change = NULL, hot_installs_yesterday = NULL
       WHERE id IN (SELECT value FROM json_each(?1))`,
    ).bind(JSON.stringify(rows.map((r) => r.id))),
    // The page then says the skill is no longer listed.
    env.DB.prepare(
      `INSERT INTO pending_purges (tag, queued_at)
       SELECT value, ?2 FROM json_each(?1) WHERE true
       ON CONFLICT (tag) DO UPDATE SET queued_at = excluded.queued_at`,
    ).bind(
      JSON.stringify(rows.map((r) => skillPageTag(r.source, r.skill_id))),
      now,
    ),
  ]);
}

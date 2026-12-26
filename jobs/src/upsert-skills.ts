import { AI_MIN_INSTALLS } from "../../convex/lib/aiFloor";
import { appDay } from "../../convex/lib/appDay";
import { isBlockedSource } from "../../convex/lib/blockedSources";
import { isGitHubSource } from "../../convex/lib/source";
import { skillPageTag } from "../../src/lib/cache-tags";
import { holdNewSources } from "./source-hold";

/** One skill as a skills.sh feed reports it. */
export type FeedSkill = {
  source: string;
  skillId: string;
  name: string;
  installs: number;
  isDuplicate: boolean;
  /** All-time rank. Only the daily sync has one; without it the row keeps its own. */
  rank?: number;
};

export type UpsertOptions = {
  /** Saved on new rows only, as where the skill first came from. */
  origin: "all-time" | "curated" | "manual" | "github";
  /**
   * False for the curated feed, whose counts are unreliable: they seed a new row
   * but never overwrite one, and never enter the install history.
   */
  ownsInstalls?: boolean;
  /** The day the counts belong to, fixed by the caller so that a sync running
   *  past midnight files everything under the day it started. */
  day?: string;
  /** Only the "add from GitHub" path. Any skills.sh feed reporting the skill
   *  clears the mark: it is an ordinary skill from then on. */
  isGitHubOnly?: boolean;
  now?: number;
};

type ExistingRow = {
  id: number;
  source: string;
  skill_id: string;
  name: string;
  installs: number;
  is_delisted: number;
  is_duplicate: number;
  is_github_only: number;
  has_history: number;
};

/**
 * Writes one page of a feed. The port of Convex's `upsertSkillsBatch`.
 *
 * It reads what it needs, decides here, then writes everything in one
 * `db.batch()`, which D1 commits or rolls back as a whole. So a step that is
 * retried repeats the page safely.
 *
 * Rows that didn't change get their own statement that sets only the rank and
 * the last-seen time. SQLite rewrites an index entry whenever an indexed column
 * is in the UPDATE, even with the same value, and D1 bills it.
 *
 * Lists go in as one JSON value each, because a query takes at most 100.
 */
export async function upsertSkills(
  db: D1Database,
  feed: FeedSkill[],
  {
    origin,
    ownsInstalls = true,
    now = Date.now(),
    day = appDay(now),
    isGitHubOnly = false,
  }: UpsertOptions,
): Promise<{ pagesQueued: number; rowsWritten: number }> {
  // The feed can repeat a skill when its order shifts between pages. A blocked
  // source is dropped before anything else, or a feed that still lists it would
  // bring a delisted row back.
  const skills = new Map(
    feed
      .filter((s) => !isBlockedSource(s.source))
      .map((s) => [key(s.source, s.skillId), s]),
  );
  if (skills.size === 0) return { pagesQueued: 0, rowsWritten: 0 };

  const { results: rows } = await db
    .prepare(
      `SELECT s.id, s.source, s.skill_id, s.name, s.installs, s.is_delisted,
              s.is_duplicate, s.is_github_only,
              EXISTS (SELECT 1 FROM install_history h WHERE h.skill = s.id)
                AS has_history
       FROM json_each(?1) j
       CROSS JOIN skills s
         ON s.source = j.value ->> 0 AND s.skill_id = j.value ->> 1`,
    )
    .bind(
      JSON.stringify([...skills.values()].map((s) => [s.source, s.skillId])),
    )
    .all<ExistingRow>();
  const existing = new Map(rows.map((r) => [key(r.source, r.skill_id), r]));

  const unchanged: unknown[] = [];
  const changed: unknown[] = [];
  const newCounts: unknown[] = [];
  const relisted: unknown[] = [];
  const crossedFloor: number[] = [];
  const pages: string[] = [];
  const unknown: FeedSkill[] = [];

  for (const [k, skill] of skills) {
    const row = existing.get(k);
    if (!row) {
      unknown.push(skill);
      continue;
    }
    const rank = skill.rank ?? null;
    const isGitHub = isGitHubSource(skill.source);
    const wasDelisted = row.is_delisted === 1;
    const installsChanged = ownsInstalls && row.installs !== skill.installs;
    const nameChanged = row.name !== skill.name;
    const adopted = row.is_github_only === 1 && !isGitHubOnly;
    const markChanged = (row.is_github_only === 1) !== isGitHubOnly;

    // The skill page shows these three. Not the count: the page loads that
    // separately, and clearing on it would rebuild every page every day.
    if (nameChanged || adopted || wasDelisted) {
      pages.push(skillPageTag(skill.source, skill.skillId));
    }
    if (ownsInstalls && (installsChanged || !row.has_history)) {
      newCounts.push([row.id, skill.installs]);
    }
    if (
      !wasDelisted &&
      !installsChanged &&
      !nameChanged &&
      !markChanged &&
      (row.is_duplicate === 1) === skill.isDuplicate
    ) {
      unchanged.push([row.id, rank]);
      continue;
    }
    changed.push([
      row.id,
      rank,
      skill.name,
      ownsInstalls ? skill.installs : row.installs,
      Number(skill.isDuplicate),
      Number(isGitHubOnly),
      Number(installsChanged),
    ]);
    if (wasDelisted) relisted.push([row.id, Number(isGitHub)]);
    // Nothing else flags a skill whose file didn't change, and the workers
    // cleared its flags while it was under the floor (convex/lib/aiFloor.ts).
    if (
      installsChanged &&
      row.installs < AI_MIN_INSTALLS &&
      skill.installs >= AI_MIN_INSTALLS
    ) {
      crossedFloor.push(row.id);
    }
  }

  // Only for the leaderboard. Curated sources are skills.sh's own picks, and an
  // admin adding by hand has looked at the source.
  const { allowed, writes: holdWrites } =
    origin === "all-time" && unknown.length > 0
      ? await holdNewSources(db, unknown, now)
      : { allowed: unknown, writes: [] };
  for (const skill of allowed) {
    // A visit before the row existed cached a 404.
    pages.push(skillPageTag(skill.source, skill.skillId));
  }

  const write = (sql: string, list: unknown[], ...values: unknown[]) =>
    list.length > 0
      ? [db.prepare(sql).bind(JSON.stringify(list), ...values)]
      : [];
  const inserted = allowed.map((s) => [
    s.source,
    s.skillId,
    s.name,
    s.installs,
    s.rank ?? null,
    Number(s.isDuplicate),
    Number(isGitHubSource(s.source)),
  ]);

  const statements = [
    ...holdWrites,
    ...write(
      `UPDATE skills
       SET last_seen_at = ?2, install_rank = coalesce(j.value ->> 1, install_rank)
       FROM json_each(?1) j WHERE skills.id = j.value ->> 0`,
      unchanged,
      now,
    ),
    // New installs mean the repo is alive, so a skill whose file we gave up
    // looking for gets another try.
    ...write(
      `UPDATE skills
       SET last_seen_at = ?2, install_rank = coalesce(j.value ->> 1, install_rank),
           name = j.value ->> 2, installs = j.value ->> 3,
           is_duplicate = j.value ->> 4, is_github_only = j.value ->> 5,
           discovery_fail_count =
             CASE j.value ->> 6 WHEN 1 THEN 0 ELSE discovery_fail_count END
       FROM json_each(?1) j WHERE skills.id = j.value ->> 0`,
      changed,
      now,
    ),
    // Back after an absence: fetch and check everything again, since the file
    // may have moved. A GitHub file is searched for first.
    ...write(
      `UPDATE skills
       SET is_delisted = 0, has_embedding = 0,
           needs_embedding = 1, needs_tagging = 1, needs_audit = 1,
           needs_discovery = j.value ->> 1,
           needs_content_fetch = 1 - (j.value ->> 1),
           needs_repo_resolution = j.value ->> 1
       FROM json_each(?1) j WHERE skills.id = j.value ->> 0`,
      relisted,
    ),
    ...write(
      `UPDATE skills SET needs_embedding = 1, needs_tagging = 1
       WHERE id IN (SELECT value FROM json_each(?1))`,
      crossedFloor,
    ),
    ...write(
      `INSERT INTO skills (
         source, skill_id, name, installs, install_rank, is_duplicate,
         needs_discovery, needs_content_fetch, needs_repo_resolution,
         needs_embedding, needs_tagging, needs_audit,
         origin, is_github_only, created_at, last_seen_at)
       SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4,
              value ->> 5, value ->> 6, 1 - (value ->> 6), value ->> 6,
              1, 1, 1, ?2, ?3, ?4, ?4
       FROM json_each(?1)`,
      inserted,
      origin,
      Number(isGitHubOnly),
      now,
    ),
    // `WHERE true` is SQLite's way to tell ON CONFLICT from a join.
    ...write(
      `INSERT INTO install_history (skill, day, installs)
       SELECT value ->> 0, ?2, value ->> 1 FROM json_each(?1) WHERE true
       ON CONFLICT (skill, day) DO UPDATE SET installs = excluded.installs`,
      newCounts,
      day,
    ),
    ...write(
      `INSERT INTO install_history (skill, day, installs)
       SELECT s.id, ?2, s.installs
       FROM json_each(?1) j
       CROSS JOIN skills s
         ON s.source = j.value ->> 0 AND s.skill_id = j.value ->> 1`,
      ownsInstalls ? inserted : [],
      day,
    ),
    ...write(
      `INSERT INTO pending_purges (tag, queued_at)
       SELECT value, ?2 FROM json_each(?1) WHERE true
       ON CONFLICT (tag) DO UPDATE SET queued_at = excluded.queued_at`,
      pages,
      now,
    ),
  ];
  const done = statements.length > 0 ? await db.batch(statements) : [];
  return {
    pagesQueued: pages.length,
    rowsWritten: done.reduce((n, r) => n + r.meta.rows_written, 0),
  };
}

function key(source: string, skillId: string): string {
  return `${source}\n${skillId}`;
}

import {
  EMBED_MIN_INSTALLS,
  MATCH_MIN_INSTALLS,
  TAG_MIN_INSTALLS,
} from "../../shared/aiFloor";
import { appDay } from "../../shared/appDay";
import { isBlockedSource } from "../../shared/blockedSources";
import { isGitHubSource } from "../../shared/source";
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

/** What each feed may do. One entry per feed, so the rules can't be mixed up. */
const FEEDS = {
  /** The daily leaderboard. The only one that holds back new sources: curated
   *  ones are skills.sh's own picks, and an admin adding by hand has looked. */
  "all-time": { ownsInstalls: true, holdsNewSources: true },
  /** Its counts are unreliable. */
  curated: { ownsInstalls: false, holdsNewSources: false },
  manual: { ownsInstalls: true, holdsNewSources: false },
  /** One listed skill looked up by itself (refresh-unseen.ts). */
  refresh: { ownsInstalls: true, holdsNewSources: false },
  /** Added from a repo that skills.sh doesn't list, so there is no count. Any
   *  other feed reporting the skill makes it an ordinary one. */
  github: { ownsInstalls: false, holdsNewSources: false },
} as const;

export type UpsertOptions = {
  /** Saved on new rows as where the skill first came from. */
  feed: keyof typeof FEEDS;
  /** The day the counts belong to, fixed by the caller so that a sync running
   *  past midnight files everything under the day it started. */
  day?: string;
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

// The rows passed to SQL as JSON. Flags are 0 or 1, as SQLite stores them.
type SeenRow = { id: number; rank: number | null };
type ChangedRow = SeenRow & {
  name: string;
  installs: number | null;
  isDuplicate: number;
  isGitHubOnly: number;
  retryDiscovery: number;
};
type RelistedRow = { id: number; isGitHub: number };
type CountRow = { id: number; installs: number };
type NewRow = {
  source: string;
  skillId: string;
  name: string;
  installs: number;
  rank: number | null;
  isDuplicate: number;
  isGitHub: number;
};

/**
 * Writes one page of a feed.
 *
 * It reads what it needs, decides here, then writes everything in one
 * `db.batch()`, which D1 commits or rolls back as a whole. So a step that is
 * retried repeats the page safely.
 *
 * Rows that didn't change get their own statement that sets only the rank and
 * the last-seen time. SQLite rewrites an index entry whenever an indexed column
 * is in the UPDATE, even with the same value, and D1 bills it.
 *
 * Lists go in as one JSON value each, because a query takes at most 100. The SQL
 * reads them by the names in the row types below.
 */
export async function upsertSkills(
  db: D1Database,
  reported: FeedSkill[],
  { feed, now = Date.now(), day = appDay(now) }: UpsertOptions,
): Promise<{ pagesQueued: number; rowsWritten: number }> {
  // The feed can repeat a skill when its order shifts between pages. A blocked
  // source is dropped before anything else, or a feed that still lists it would
  // bring a delisted row back.
  const { ownsInstalls, holdsNewSources } = FEEDS[feed];
  const isGitHubOnly = feed === "github";
  const skills = new Map(
    reported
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
         ON s.source = j.value ->> 'source'
         AND s.skill_id = j.value ->> 'skillId'`,
    )
    .bind(
      JSON.stringify(
        [...skills.values()].map(({ source, skillId }) => ({
          source,
          skillId,
        })),
      ),
    )
    .all<ExistingRow>();
  const existing = new Map(rows.map((r) => [key(r.source, r.skill_id), r]));

  const unchanged: SeenRow[] = [];
  const changed: ChangedRow[] = [];
  const newCounts: CountRow[] = [];
  const relisted: RelistedRow[] = [];
  const crossedFloor: { id: number; embed: number; tag: number }[] = [];
  const pages: { tag: string }[] = [];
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
      pages.push({ tag: skillPageTag(skill.source, skill.skillId) });
    }
    if (ownsInstalls && (installsChanged || !row.has_history)) {
      newCounts.push({ id: row.id, installs: skill.installs });
    }
    if (
      !wasDelisted &&
      !installsChanged &&
      !nameChanged &&
      !markChanged &&
      (row.is_duplicate === 1) === skill.isDuplicate
    ) {
      unchanged.push({ id: row.id, rank });
      continue;
    }
    changed.push({
      id: row.id,
      rank,
      name: skill.name,
      // Null keeps whatever is stored when this commits. `row` was read earlier,
      // so writing its count back could undo another job's.
      installs: ownsInstalls ? skill.installs : null,
      isDuplicate: Number(skill.isDuplicate),
      isGitHubOnly: Number(isGitHubOnly),
      retryDiscovery: Number(installsChanged),
    });
    if (wasDelisted) {
      relisted.push({ id: row.id, isGitHub: Number(isGitHub) });
    }
    // Nothing else flags a skill whose file didn't change, and the workers
    // cleared its flags while it was under the floors (shared/aiFloor.ts).
    const crossed = (floor: number) =>
      installsChanged && row.installs < floor && skill.installs >= floor;
    // Twice: past the second, its vector moves to where repo matching looks.
    const embed = crossed(EMBED_MIN_INSTALLS) || crossed(MATCH_MIN_INSTALLS);
    const tag = crossed(TAG_MIN_INSTALLS);
    if (embed || tag) {
      crossedFloor.push({ id: row.id, embed: Number(embed), tag: Number(tag) });
    }
  }

  const { allowed, writes: holdWrites } =
    holdsNewSources && unknown.length > 0
      ? await holdNewSources(db, unknown, now)
      : { allowed: unknown, writes: [] };
  for (const skill of allowed) {
    // A visit before the row existed cached a 404.
    pages.push({ tag: skillPageTag(skill.source, skill.skillId) });
  }

  const write = <Row extends object>(
    sql: string,
    rows: Row[],
    ...values: unknown[]
  ) =>
    rows.length > 0
      ? [db.prepare(sql).bind(JSON.stringify(rows), ...values)]
      : [];
  const inserted: NewRow[] = allowed.map((s) => ({
    source: s.source,
    skillId: s.skillId,
    name: s.name,
    installs: s.installs,
    rank: s.rank ?? null,
    isDuplicate: Number(s.isDuplicate),
    isGitHub: Number(isGitHubSource(s.source)),
  }));

  const countedDay = ownsInstalls ? day : null;
  const statements = [
    ...holdWrites,
    ...write(
      `UPDATE skills
       SET last_seen_at = ?2, counted_day = coalesce(?3, counted_day),
           install_rank = coalesce(j.value ->> 'rank', install_rank)
       FROM json_each(?1) j WHERE skills.id = j.value ->> 'id'`,
      unchanged,
      now,
      countedDay,
    ),
    // New installs mean the repo is alive, so a skill whose file we gave up
    // looking for gets another try.
    ...write(
      `UPDATE skills
       SET last_seen_at = ?2, counted_day = coalesce(?3, counted_day),
           install_rank = coalesce(j.value ->> 'rank', install_rank),
           name = j.value ->> 'name',
           installs = coalesce(j.value ->> 'installs', installs),
           is_duplicate = j.value ->> 'isDuplicate',
           is_github_only = j.value ->> 'isGitHubOnly',
           discovery_fail_count = CASE j.value ->> 'retryDiscovery'
             WHEN 1 THEN 0 ELSE discovery_fail_count END
       FROM json_each(?1) j WHERE skills.id = j.value ->> 'id'`,
      changed,
      now,
      countedDay,
    ),
    // Back after an absence: fetch and check everything again, since the file
    // may have moved. A GitHub file is searched for first.
    ...write(
      `UPDATE skills
       SET is_delisted = 0, has_embedding = 0,
           needs_embedding = 1, needs_tagging = 1, needs_audit = 1,
           needs_discovery = j.value ->> 'isGitHub',
           needs_content_fetch = 1 - (j.value ->> 'isGitHub'),
           needs_repo_resolution = j.value ->> 'isGitHub'
       FROM json_each(?1) j WHERE skills.id = j.value ->> 'id'`,
      relisted,
    ),
    ...write(
      `UPDATE skills
       SET needs_embedding = max(needs_embedding, j.value ->> 'embed'),
           needs_tagging = max(needs_tagging, j.value ->> 'tag')
       FROM json_each(?1) j WHERE skills.id = j.value ->> 'id'`,
      crossedFloor,
    ),
    // The hold is checked again here, because an admin can reject a source after
    // `holdNewSources` read it.
    ...write(
      `INSERT INTO skills (
         source, skill_id, name, installs, install_rank, is_duplicate,
         needs_discovery, needs_content_fetch, needs_repo_resolution,
         needs_embedding, needs_tagging, needs_audit,
         origin, is_github_only, created_at, last_seen_at, counted_day)
       SELECT value ->> 'source', value ->> 'skillId', value ->> 'name',
              value ->> 'installs', value ->> 'rank', value ->> 'isDuplicate',
              value ->> 'isGitHub', 1 - (value ->> 'isGitHub'),
              value ->> 'isGitHub', 1, 1, 1, ?2, ?3, ?4, ?4, ?6
       FROM json_each(?1)
       WHERE ?5 = 0 OR NOT EXISTS (
         SELECT 1 FROM held_sources h
         WHERE h.source = lower(value ->> 'source') AND h.status <> 'approved')`,
      inserted,
      feed,
      Number(isGitHubOnly),
      now,
      Number(holdsNewSources),
      countedDay,
    ),
    // `WHERE true` is SQLite's way to tell ON CONFLICT from a join.
    ...write(
      `INSERT INTO install_history (skill, day, installs)
       SELECT value ->> 'id', ?2, value ->> 'installs'
       FROM json_each(?1) WHERE true
       ON CONFLICT (skill, day) DO UPDATE SET installs = excluded.installs`,
      newCounts,
      day,
    ),
    ...write(
      `INSERT INTO install_history (skill, day, installs)
       SELECT s.id, ?2, s.installs
       FROM json_each(?1) j
       CROSS JOIN skills s
         ON s.source = j.value ->> 'source'
         AND s.skill_id = j.value ->> 'skillId'`,
      ownsInstalls ? inserted : [],
      day,
    ),
    ...write(
      `INSERT INTO pending_purges (tag, queued_at)
       SELECT value ->> 'tag', ?2 FROM json_each(?1) WHERE true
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

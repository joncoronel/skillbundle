import { isBlockedSource } from "@shared/blockedSources";
import type { RepoStanding } from "@/lib/add-skill";
import type { Database } from "./database";

/**
 * Skills asked for on /add. A repo we have never listed is reviewed once on /dev, and
 * after that its skills go straight in. The jobs Worker lists what is approved
 * (jobs/src/add-requested.ts).
 *
 * Sources are lowercase here, as skills.sh writes them.
 */

export type RepoState = {
  /** "refused" is a blocked repo, or one an admin turned down. */
  standing: RepoStanding | "refused";
  /** Skills of the repo that are in the catalog. */
  listed: Set<string>;
  /** And that were asked for and aren't yet. */
  asked: Set<string>;
};

export async function getRepoState(
  db: Database,
  source: string,
  gitHubId: number,
): Promise<RepoState> {
  const [{ results: rows }, { results: asked }, decided] = await Promise.all([
    // By id too: a repo can be listed under the name it had before.
    db
      .prepare(
        `SELECT source, skill_id AS skillId, is_public_add AS isPublicAdd,
                is_delisted AS isDelisted
         FROM skills WHERE source = ?1
         UNION
         SELECT source, skill_id, is_public_add, is_delisted
         FROM skills WHERE github_repo_id = ?2`,
      )
      .bind(source, gitHubId)
      .all<{
        source: string;
        skillId: string;
        isPublicAdd: number;
        isDelisted: number;
      }>(),
    db
      .prepare(
        "SELECT skill_id AS skillId FROM skill_requests WHERE source = ?1",
      )
      .bind(source)
      .all<{ skillId: string }>(),
    db
      .prepare(
        `SELECT (SELECT status FROM requested_repos WHERE source = ?1) AS request,
                (SELECT status FROM held_sources WHERE source = ?1) AS hold`,
      )
      .bind(source)
      .first<{ request: string | null; hold: string | null }>(),
  ]);
  const live = rows.filter((r) => r.isDelisted === 0);
  const standing = (() => {
    if (
      [source, ...rows.map((r) => r.source)].some(isBlockedSource) ||
      decided?.request === "rejected" ||
      decided?.hold === "rejected"
    )
      return "refused";
    // Rows left by the old public add page prove nothing: anyone could make one.
    if (decided?.request === "approved" || live.some((r) => !r.isPublicAdd))
      return "known";
    return decided?.request === "waiting" ? "waiting" : "new";
  })();
  return {
    standing,
    listed: new Set(live.map((r) => r.skillId)),
    asked: new Set(asked.map((r) => r.skillId)),
  };
}

export type NewRequest = {
  source: string;
  /** Goes straight in. */
  isKnown: boolean;
  stars: number;
  accountCreated: string | null;
  skills: {
    skillId: string;
    name: string;
    description: string;
    fileUrl: string;
  }[];
};

export async function saveRequest(
  db: Database,
  { source, isKnown, stars, accountCreated, skills }: NewRequest,
  now = Date.now(),
): Promise<void> {
  // The repo first: its skills point at it. A decision made meanwhile stands, except that
  // one still waiting can have become known.
  await db
    .prepare(
      `INSERT INTO requested_repos
         (source, status, requested_at, decided_at, stars, account_created)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT (source) DO UPDATE SET
         status = excluded.status, decided_at = excluded.decided_at,
         stars = excluded.stars,
         account_created = coalesce(excluded.account_created, account_created)
       WHERE status = 'waiting'`,
    )
    .bind(
      source,
      isKnown ? "approved" : "waiting",
      now,
      isKnown ? now : null,
      stars,
      accountCreated,
    )
    .all();
  await db
    .prepare(
      `INSERT INTO skill_requests
         (source, skill_id, name, description, file_url, requested_at)
       SELECT ?1, value ->> 'skillId', value ->> 'name', value ->> 'description',
              value ->> 'fileUrl', ?3
       FROM json_each(?2) WHERE true
       ON CONFLICT (source, skill_id) DO UPDATE SET
         name = excluded.name, description = excluded.description,
         file_url = excluded.file_url`,
    )
    .bind(source, JSON.stringify(skills), now)
    .all();
}

export type RequestedRepo = {
  source: string;
  requestedAt: number;
  stars: number | null;
  accountCreated: string | null;
  skills: { skillId: string; description: string; fileUrl: string }[];
};

const LIST_LIMIT = 100;

/** Repos waiting for a review, the longest wait first. */
export async function listWaiting(db: Database): Promise<RequestedRepo[]> {
  const { results } = await db
    .prepare(
      `SELECT source, requested_at AS requestedAt, stars,
              account_created AS accountCreated,
              (SELECT json_group_array(json_object(
                 'skillId', s.skill_id, 'description', s.description,
                 'fileUrl', s.file_url))
               FROM skill_requests s WHERE s.source = r.source) AS skills
       FROM requested_repos r WHERE status = 'waiting'
       ORDER BY requested_at LIMIT ${LIST_LIMIT}`,
    )
    .all<Omit<RequestedRepo, "skills"> & { skills: string }>();
  return results.map((r) => ({
    ...r,
    skills: JSON.parse(r.skills) as RequestedRepo["skills"],
  }));
}

/**
 * Approving is final, because the jobs list the skills right away: blocking the source is
 * how to take them down. Turning one down can be undone. False when it isn't waiting any
 * more.
 */
export async function decideRequest(
  db: Database,
  source: string,
  decision: "approved" | "rejected",
  { undo = false, now = Date.now() } = {},
): Promise<boolean> {
  if (undo && decision === "approved") return false;
  const [from, to] = undo ? ["rejected", "waiting"] : ["waiting", decision];
  const { results } = await db
    .prepare(
      `UPDATE requested_repos SET status = ?3, decided_at = ?4
       WHERE source = lower(?1) AND status = ?2 RETURNING source`,
    )
    .bind(source, from, to, undo ? null : now)
    .all();
  if (results.length > 0 && to === "approved") {
    // The same repo, held when skills.sh listed it: it has been looked at now.
    await db
      .prepare(
        `UPDATE held_sources SET status = 'approved', decided_at = ?2
         WHERE source = lower(?1) AND status IN ('held', 'unchecked')`,
      )
      .bind(source, now)
      .all();
  }
  return results.length > 0;
}

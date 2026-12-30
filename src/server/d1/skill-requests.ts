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
  /** Skills of the repo that are in the catalog, each with the source it's under. That is
   *  the repo's old name when it was renamed. */
  listed: Map<string, string>;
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
                is_delisted AS isDelisted, i.first_repo_id AS firstRepoId
         FROM (SELECT * FROM skills WHERE source = ?1
               UNION SELECT * FROM skills WHERE github_repo_id = ?2) s
         LEFT JOIN repo_identities i ON i.repo = s.source`,
      )
      .bind(source, gitHubId)
      .all<{
        source: string;
        skillId: string;
        isPublicAdd: number;
        isDelisted: number;
        firstRepoId: number | null;
      }>(),
    db
      .prepare(
        "SELECT skill_id AS skillId FROM skill_requests WHERE source = ?1",
      )
      .bind(source)
      .all<{ skillId: string }>(),
    db
      .prepare(
        `SELECT r.status AS request, r.github_repo_id AS repoId,
                (SELECT status FROM held_sources WHERE source = ?1) AS hold
         FROM (SELECT 1) LEFT JOIN requested_repos r ON r.source = ?1`,
      )
      .bind(source)
      .first<{
        request: string | null;
        repoId: number | null;
        hold: string | null;
      }>(),
  ]);
  const live = rows.filter((r) => r.isDelisted === 0);
  // A name can be taken by someone else once its owner gives it up, so it has to be the
  // repo we knew. Null is one whose id we haven't looked up yet. One that was already gone
  // when we did has -1, which nothing matches.
  const isSame = (id: number | null | undefined) =>
    id === null || id === gitHubId;
  const standing = (() => {
    if (
      [source, ...rows.map((r) => r.source)].some(isBlockedSource) ||
      decided?.request === "rejected" ||
      decided?.hold === "rejected"
    )
      return "refused";
    // Rows left by the old public add page prove nothing: anyone could make one.
    if (
      (decided?.request === "approved" && isSame(decided.repoId)) ||
      live.some((r) => !r.isPublicAdd && isSame(r.firstRepoId))
    )
      return "known";
    return decided?.request === "waiting" ? "waiting" : "new";
  })();
  return {
    standing,
    listed: new Map(
      // Its name now last, so that it wins.
      [
        ...live.filter((r) => r.source !== source),
        ...live.filter((r) => r.source === source),
      ].map((r) => [r.skillId, r.source]),
    ),
    asked: new Set(asked.map((r) => r.skillId)),
  };
}

export type NewRequest = {
  source: string;
  /** Goes straight in. */
  gitHubId: number;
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
  { source, gitHubId, isKnown, stars, accountCreated, skills }: NewRequest,
  now = Date.now(),
): Promise<void> {
  // The repo first: its skills point at it. A decision made meanwhile stands, except that
  // one still waiting can have become known.
  await db
    .prepare(
      `INSERT INTO requested_repos
         (source, status, requested_at, decided_at, stars, account_created,
          github_repo_id)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (source) DO UPDATE SET
         status = excluded.status, decided_at = excluded.decided_at,
         stars = excluded.stars,
         account_created = coalesce(excluded.account_created, account_created),
         github_repo_id = excluded.github_repo_id
       WHERE status = 'waiting'
         -- Approved, but that was another repo.
         OR (status = 'approved' AND github_repo_id IS NOT excluded.github_repo_id)`,
    )
    .bind(
      source,
      isKnown ? "approved" : "waiting",
      now,
      isKnown ? now : null,
      stars,
      accountCreated,
      gitHubId,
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
  // Together, or one that stops halfway couldn't be approved again.
  const [decided] = await db.batch([
    db
      .prepare(
        `UPDATE requested_repos SET status = ?3, decided_at = ?4
         WHERE source = lower(?1) AND status = ?2 RETURNING source`,
      )
      .bind(source, from, to, undo ? null : now),
    // The same repo, held when skills.sh listed it: it has been looked at now.
    db
      .prepare(
        `UPDATE held_sources SET status = 'approved', decided_at = ?2
         WHERE source = lower(?1) AND status IN ('held', 'unchecked')
           AND EXISTS (SELECT 1 FROM requested_repos
                       WHERE source = lower(?1) AND status = 'approved'
                         AND decided_at = ?2)`,
      )
      .bind(source, now),
  ]);
  return decided!.results.length > 0;
}

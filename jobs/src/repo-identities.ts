import { resolveRepoIdentity } from "../../shared/github";
import { isGitHubSource } from "../../shared/source";
import type { Env } from "./env";
import { eachOf, GITHUB_WAIT_SECONDS, OUTAGE_MIN } from "./steps";

export const IDENTITIES_PER_STEP = 50;
const CONCURRENCY = 5;
/** Renames are rare. This is about 900 repos a day. */
const CHECK_AGAIN_AFTER_MS = 14 * 86_400_000;
/** The first run after an import has the most, about 7,000. */
const MAX_REPOS = 10_000;
/** Stored for a repo GitHub doesn't have, so it isn't looked for as a new one. */
const NO_REPO = -1;
/** The mark on a skill says "9+" from ten on. */
const MAX_COPIES = 100;

/**
 * GitHub's stable id and current name for each repo. A rename keeps the id, so it
 * finds old names of a repo we list, and blocked repos under a new one. Each
 * repo is asked every two weeks, a share of them a day.
 */
export async function listReposToIdentify(
  env: Env,
  now: number,
): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT repo FROM (
       SELECT source AS repo FROM skills
       WHERE needs_repo_resolution = 1 AND instr(source, '/') > 0
         AND source NOT IN (SELECT repo FROM repo_identities)
       UNION
       SELECT repo FROM repo_identities WHERE resolved_at < ?1)
     ORDER BY random() LIMIT ?2`,
  )
    .bind(now - CHECK_AGAIN_AFTER_MS, MAX_REPOS)
    .all<{ repo: string }>();
  return results.map((r) => r.repo);
}

export type IdentityResult = {
  checked: number;
  /** No answer from GitHub. The next run asks again. */
  unanswered: number;
};

/** `since` is when the list was made: a repo checked after that is skipped. */
export async function identifyRepos(
  env: Env,
  repos: string[],
  since: number,
): Promise<IdentityResult & { waitSeconds?: number }> {
  const { results: left } = await env.DB.prepare(
    `SELECT value AS repo FROM json_each(?1)
     WHERE value NOT IN (
       SELECT repo FROM repo_identities WHERE resolved_at >= ?2)`,
  )
    .bind(JSON.stringify(repos), since)
    .all<{ repo: string }>();
  const found: { repo: string; id: number | null; name: string | null }[] = [];
  let unanswered = 0;
  let limited = false;
  await eachOf(
    left.map((r) => r.repo).filter(isGitHubSource),
    CONCURRENCY,
    async (repo) => {
      if (limited) return;
      const answer = await resolveRepoIdentity(repo);
      if (answer.status === "rate_limited") limited = true;
      else if (answer.status === "error") unanswered++;
      else if (answer.status === "not_found") {
        found.push({ repo, id: null, name: null });
      } else found.push({ repo, id: answer.repoId, name: answer.liveName });
    },
  );
  await env.DB.prepare(
    `INSERT INTO repo_identities
       (repo, repo_id, first_repo_id, live_name, resolved_at)
     SELECT value ->> 'repo', value ->> 'id',
            coalesce(value ->> 'id', ${NO_REPO}), value ->> 'name', ?2
     FROM json_each(?1) WHERE true
     ON CONFLICT (repo) DO UPDATE SET
       repo_id = excluded.repo_id,
       first_repo_id = coalesce(first_repo_id, excluded.first_repo_id),
       live_name = excluded.live_name,
       resolved_at = excluded.resolved_at`,
  )
    .bind(JSON.stringify(found), Date.now())
    .run();
  if (unanswered >= OUTAGE_MIN && found.length === 0 && !limited) {
    throw new Error(`GitHub answered for none of ${unanswered} repos`);
  }
  return {
    checked: found.length,
    unanswered,
    waitSeconds: limited ? GITHUB_WAIT_SECONDS : undefined,
  };
}

/** Copies the repos' ids and names to their skills, then counts each skill's
 *  copies. Returns how many skills changed. */
export async function applyIdentities(
  env: Env,
): Promise<{ identified: number; recounted: number }> {
  const identified = await env.DB.prepare(
    `UPDATE skills
     SET github_repo_id = coalesce(i.repo_id, ${NO_REPO}),
         repo_live_name = coalesce(i.live_name, ''),
         needs_repo_resolution = 0
     FROM repo_identities i
     WHERE i.repo = skills.source
       AND (needs_repo_resolution = 1
            OR github_repo_id IS NOT coalesce(i.repo_id, ${NO_REPO})
            OR repo_live_name IS NOT coalesce(i.live_name, ''))`,
  ).run();
  // Two kinds of copy: the same repo under another name, and the same file in
  // another repo. A GitHub skill whose repo isn't identified yet has neither, or
  // every skill with its file would look like one.
  const recounted = await env.DB.prepare(
    `WITH live AS (
       SELECT id, skill_id, content_hash AS hash, github_repo_id AS repo,
              github_repo_id IS NULL AND instr(source, '/') > 0 AS is_unknown
       FROM skills WHERE is_delisted = 0),
     names AS (
       SELECT repo, skill_id, count(*) AS n FROM live WHERE repo > 0
       GROUP BY repo, skill_id),
     files AS (
       SELECT hash, count(*) AS n FROM live WHERE repo > 0 AND hash IS NOT NULL
       GROUP BY hash),
     own_files AS (
       SELECT hash, repo, count(*) AS n FROM live
       WHERE repo > 0 AND hash IS NOT NULL GROUP BY hash, repo),
     counts AS (
       SELECT live.id, min(${MAX_COPIES},
                coalesce(names.n - 1, 0) + CASE is_unknown WHEN 1 THEN 0
                  ELSE coalesce(files.n, 0) - coalesce(own_files.n, 0) END) AS n
       FROM live
       LEFT JOIN names ON names.repo = live.repo
         AND names.skill_id = live.skill_id
       LEFT JOIN files ON files.hash = live.hash
       LEFT JOIN own_files ON own_files.hash = live.hash
         AND own_files.repo = live.repo)
     UPDATE skills SET copy_count = counts.n FROM counts
     WHERE counts.id = skills.id AND coalesce(copy_count, 0) <> counts.n`,
  ).run();
  return {
    identified: identified.meta.changes,
    recounted: recounted.meta.changes,
  };
}

import {
  fetchRepoTree,
  indexSkillMds,
  NOT_MODIFIED,
  RATE_LIMITED,
} from "../../convex/lib/github";
import { pathFromRawUrl } from "../../convex/lib/skillMd";
import type { Env } from "./env";
import { eachOf } from "./steps";

export const REPOS_PER_STEP = 40;
/** A tree can be several megabytes, and a Worker has 128. */
const CONCURRENCY = 4;
/** GitHub says how long only sometimes. Its hourly limit is the longest. */
const RATE_LIMIT_WAIT_SECONDS = 10 * 60;
/** A step can return 1 MB, and a name takes about 30 bytes. */
const MAX_REPOS = 25_000;

export type SweepResult = {
  swept: number;
  /** No file list: the repo is gone, or too big for GitHub's Tree API. */
  skipped: number;
  /** Skills whose SKILL.md changed. */
  changed: number;
  waitSeconds?: number;
};

/** Repos to look at, the longest unseen first, so one cut short catches up. */
export async function listRepos(env: Env): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT s.source FROM skills s
     LEFT JOIN repo_sweeps r ON r.repo = s.source
     WHERE s.is_delisted = 0 AND instr(s.source, '/') > 0
       AND s.skill_md_url <> ''
     GROUP BY s.source
     ORDER BY coalesce(r.swept_at, 0), s.source LIMIT ?1`,
  )
    .bind(MAX_REPOS)
    .all<{ source: string }>();
  return results.map((r) => r.source);
}

type SkillRow = {
  id: number;
  source: string;
  skill_md_url: string;
  github_blob_sha: string | null;
};

/**
 * Finds changed SKILL.md files without downloading them. One request lists a
 * repo's files with a hash for each, and costs nothing when the repo hasn't
 * changed. The port of convex/freshness.ts, whose header has the reasons.
 *
 * What it can't see is left to `markStale`: sites have no file list, some repos
 * are too big for one, and a file that moved has to be found again.
 */
export async function sweepRepos(
  env: Env,
  repos: string[],
  since: number,
): Promise<SweepResult> {
  const list = JSON.stringify(repos);
  const [skillRows, sweepRows] = await env.DB.batch([
    env.DB.prepare(
      `SELECT s.id, s.source, s.skill_md_url, s.github_blob_sha
       FROM json_each(?1) j CROSS JOIN skills s ON s.source = j.value
       WHERE s.is_delisted = 0 AND s.skill_md_url <> ''`,
    ).bind(list),
    env.DB.prepare(
      `SELECT repo, branch, etag, swept_at FROM repo_sweeps
       WHERE repo IN (SELECT value FROM json_each(?1))`,
    ).bind(list),
  ]);
  const skills = new Map<string, SkillRow[]>();
  for (const row of skillRows!.results as SkillRow[]) {
    skills.set(row.source, [...(skills.get(row.source) ?? []), row]);
  }
  const sweeps = new Map(
    (
      sweepRows!.results as {
        repo: string;
        branch: string;
        etag: string | null;
        swept_at: number;
      }[]
    ).map((r) => [r.repo, r]),
  );

  let swept = 0;
  let skipped = 0;
  let limited = false;
  const hashes: { id: number; sha: string; changed: number }[] = [];
  const states: { repo: string; branch: string; etag: string | null }[] = [];
  await eachOf(repos, CONCURRENCY, async (repo) => {
    const state = sweeps.get(repo);
    // Done before this step was cut off or repeated.
    if (limited || (state && state.swept_at >= since)) return;
    const files = (skills.get(repo) ?? []).flatMap((s) => {
      const at = pathFromRawUrl(s.skill_md_url);
      return at ? [{ ...s, ...at }] : [];
    });
    if (files.length === 0) return;

    const [owner, name] = repo.split("/") as [string, string];
    // The saved branch first: that is the one the ETag is for.
    const branches = [
      ...new Set([state?.branch, files[0]!.branch, "main", "master"]),
    ].filter((b): b is string => Boolean(b));
    // "Not changed" says nothing about a file we have no hash for.
    const etag = files.every((f) => f.github_blob_sha)
      ? (state?.etag ?? undefined)
      : undefined;
    const tree = await fetchRepoTree(owner, name, branches, { etag });

    if (tree === RATE_LIMITED) {
      limited = true;
      return;
    }
    if (tree === null) {
      skipped++;
      return;
    }
    swept++;
    if (tree === NOT_MODIFIED) {
      states.push({ repo, branch: state!.branch, etag: state!.etag });
      return;
    }
    states.push({ repo, branch: tree.branch, etag: tree.etag ?? null });
    const { shaByPath } = indexSkillMds(tree.entries);
    for (const file of files) {
      const sha = shaByPath.get(file.path);
      // Not there: it moved or was deleted. The fetch fails and finds out.
      if (!sha || sha === file.github_blob_sha) continue;
      // A first hash is only something to compare with next time.
      hashes.push({ id: file.id, sha, changed: file.github_blob_sha ? 1 : 0 });
    }
  });

  // Together, so an ETag is never saved without the changes it stands for.
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE skills
       SET github_blob_sha = j.value ->> 'sha',
           needs_content_fetch =
             max(needs_content_fetch, j.value ->> 'changed')
       FROM json_each(?1) j
       WHERE skills.id = j.value ->> 'id' AND is_delisted = 0`,
    ).bind(JSON.stringify(hashes)),
    env.DB.prepare(
      `INSERT INTO repo_sweeps (repo, branch, etag, swept_at)
       SELECT value ->> 'repo', value ->> 'branch', value ->> 'etag', ?2
       FROM json_each(?1) WHERE true
       ON CONFLICT (repo) DO UPDATE SET
         branch = excluded.branch, etag = excluded.etag,
         swept_at = excluded.swept_at`,
    ).bind(JSON.stringify(states), Date.now()),
  ]);
  return {
    swept,
    skipped,
    changed: hashes.filter((h) => h.changed).length,
    waitSeconds: limited ? RATE_LIMIT_WAIT_SECONDS : undefined,
  };
}

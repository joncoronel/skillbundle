import {
  planDirPlacements,
  planNamePlacements,
  planProbePlacements,
  type Placement,
} from "../../convex/lib/discoveryPlacement";
import {
  fetchRepoTree,
  GitHubNoAnswerError,
  indexSkillMds,
  lookUpDefaultBranch,
  NOT_MODIFIED,
  parseSkillMdName,
  RATE_LIMITED,
  rawGitHubUrl,
} from "../../convex/lib/github";
import type { Env } from "./env";
import { queuePages } from "./queue-pages";
import { rawFileExists, readRawFile } from "./raw-files";
import { GITHUB_WAIT_SECONDS } from "./steps";

/** Repos a pass, and there are two a night. Only the first run after an import has more than a few hundred. */
const MAX_SOURCES = 3000;

export type FindResult = {
  found: number;
  notFound: number;
  /** Left waiting, because GitHub didn't say whether there is a file. */
  unanswered: number;
  waitSeconds?: number;
};

export async function listSourcesToSearch(env: Env): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT source FROM skills
     WHERE needs_discovery = 1 AND is_delisted = 0 AND instr(source, '/') > 0
     ORDER BY random() LIMIT ?1`,
  )
    .bind(MAX_SOURCES)
    .all<{ source: string }>();
  return results.map((r) => r.source);
}

/**
 * Finds the SKILL.md of every waiting skill in one repo. The port of Convex's
 * `discoverSkillMdUrls`. Which file belongs to which skill is decided in
 * convex/lib/discoveryPlacement.ts, and docs/skill-lifecycle.md explains it.
 *
 * Unlike there, no answer from GitHub leaves the skills waiting for the next
 * pass. It would otherwise be recorded as "no file" for skills that have one.
 */
export async function findFiles(env: Env, source: string): Promise<FindResult> {
  const { results: rows } = await env.DB.prepare(
    `SELECT id, skill_id, has_content_fetch_error FROM skills
     WHERE source = ?1 AND needs_discovery = 1 AND is_delisted = 0`,
  )
    .bind(source)
    .all<Row>();
  if (rows.length === 0) return { found: 0, notFound: 0, unanswered: 0 };
  try {
    return await search(env, source, rows);
  } catch (e) {
    if (!(e instanceof GitHubNoAnswerError)) throw e;
    if (e.rateLimited) {
      return {
        found: 0,
        notFound: 0,
        unanswered: 0,
        waitSeconds: GITHUB_WAIT_SECONDS,
      };
    }
    console.error(`Search of ${source} left for the next pass`, e);
    return { found: 0, notFound: 0, unanswered: rows.length };
  }
}

/** A string cut out of a file can keep the whole file in memory. This one doesn't. */
const copyOf = (text: string | null) =>
  text && new TextDecoder().decode(new TextEncoder().encode(text));

type Row = { id: number; skill_id: string; has_content_fetch_error: number };

async function search(
  env: Env,
  source: string,
  rows: Row[],
): Promise<FindResult> {
  const skills = rows.map((r) => ({
    docId: String(r.id),
    skillId: r.skill_id,
  }));
  const [owner, repo] = source.split("/") as [string, string];
  const defaultBranch = await lookUpDefaultBranch(owner, repo);
  // Only this branch. Trying others when it gives an error could find an old copy.
  const tree = await fetchRepoTree(owner, repo, [defaultBranch], {
    strict: true,
  });
  if (tree === RATE_LIMITED) {
    throw new GitHubNoAnswerError(`Rate limited at ${source}`, true);
  }
  const listing = tree === NOT_MODIFIED ? null : tree;
  const urlOf = (path: string) =>
    rawGitHubUrl(source, listing?.branch ?? defaultBranch, path);

  const placements: Placement[] = [];
  const unplaced = () => {
    const placed = new Set(placements.map((p) => p.skill.docId));
    return skills.filter((s) => !placed.has(s.docId));
  };
  const { candidates, byDir, shaByPath } = indexSkillMds(
    listing?.entries ?? [],
  );
  placements.push(...planDirPlacements(skills, byDir));
  if (!listing || listing.truncated) {
    // No list of the repo's files, or only the start of one. Try the usual places.
    placements.push(
      ...(await planProbePlacements({
        skills: unplaced(),
        probe: (path) => rawFileExists(urlOf(path)),
      })),
    );
  }
  // By the file's hash, so copies are read once. One repo has 10,807 files and
  // 4,261 different ones, which took half of the step's time limit.
  const names = new Map<string, Promise<string | null>>();
  const nameOf = (path: string) => {
    const key = shaByPath.get(path) ?? path;
    let name = names.get(key);
    if (!name) {
      name = readRawFile(urlOf(path)).then((raw) =>
        raw ? copyOf(parseSkillMdName(raw)) : null,
      );
      names.set(key, name);
    }
    return name;
  };
  const usedPaths = new Set(placements.map((p) => p.path));
  placements.push(
    ...(await planNamePlacements({
      remaining: unplaced(),
      candidates: candidates.filter((path) => !usedPaths.has(path)),
      usedPaths,
      readNames: (paths) =>
        Promise.all(
          paths.map(async (path) => {
            const name = await nameOf(path);
            return name ? { path, name } : null;
          }),
        ),
    })),
  );

  const placed = new Map(
    placements.map((p) => [Number(p.skill.docId), p.path]),
  );
  const found = [...placed].map(([id, path]) => ({
    id,
    url: urlOf(path),
    sha: shaByPath.get(path) ?? null,
  }));
  const notFound = rows.filter((r) => !placed.has(r.id));
  // The page warns while no file is known.
  const pages = rows.filter(
    (r) => placed.has(r.id) === (r.has_content_fetch_error === 1),
  );
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE skills
       SET skill_md_url = j.value ->> 'url',
           github_blob_sha = coalesce(j.value ->> 'sha', github_blob_sha),
           needs_discovery = 0, needs_content_fetch = 1,
           discovery_fail_count = 0, has_content_fetch_error = 0
       FROM json_each(?1) j
       WHERE skills.id = j.value ->> 'id' AND is_delisted = 0`,
    ).bind(JSON.stringify(found)),
    env.DB.prepare(
      `UPDATE skills
       SET skill_md_url = '', needs_discovery = 0, needs_content_fetch = 0,
           discovery_fail_count = discovery_fail_count + 1,
           has_content_fetch_error = 1, content_fetched_at = ?2
       WHERE id IN (SELECT value FROM json_each(?1)) AND is_delisted = 0`,
    ).bind(JSON.stringify(notFound.map((r) => r.id)), now),
    queuePages(
      env.DB,
      pages.map((r) => ({ source, skill_id: r.skill_id })),
      now,
    ),
  ]);
  return { found: found.length, notFound: notFound.length, unanswered: 0 };
}

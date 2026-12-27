import type { WorkflowStep } from "cloudflare:workers";
import type { Env } from "./env";
import {
  fetchFromGitHub,
  fetchFromSkillsSh,
  FILES_PER_STEP,
  listFilesToFetch,
  SITES_PER_STEP,
  type FetchResult,
} from "./fetch-files";
import { findFiles, listSourcesToSearch, type FindResult } from "./find-files";
import { markStale } from "./mark-stale";
import { addTo, inChunks, RETRY, type Part } from "./steps";
import {
  listRepos,
  REPOS_PER_STEP,
  sweepRepos,
  type SweepResult,
} from "./sweep-repos";

type Counts<R> = Omit<R, "waitSeconds">;
export type FilesResult = {
  sweep: Counts<SweepResult>;
  search: Counts<FindResult>;
  github: FetchResult;
  sites: FetchResult;
};

/**
 * Keeps every skill's SKILL.md current: see which changed, find the ones without
 * an address, then fetch what is waiting. Each part works from what is flagged in
 * the database, so one that gives up only leaves its work for tomorrow.
 */
export async function updateFiles(
  env: Env,
  step: WorkflowStep,
  part: Part,
): Promise<FilesResult> {
  const total: FilesResult = {
    sweep: { swept: 0, skipped: 0, changed: 0 },
    search: { found: 0, notFound: 0, unanswered: 0 },
    github: { changed: 0, unchanged: 0, failed: 0, unanswered: 0 },
    sites: { changed: 0, unchanged: 0, failed: 0, unanswered: 0 },
  };
  const findAll = async () => {
    const sources = await step.do("list searches", RETRY, () =>
      listSourcesToSearch(env),
    );
    await inChunks(
      step,
      "find",
      sources,
      1,
      ([source]) => findFiles(env, source!),
      addTo(total.search),
    );
  };
  const fetchAll = async () => {
    const ids = await step.do("list GitHub files", RETRY, () =>
      listFilesToFetch(env, "github"),
    );
    await inChunks(
      step,
      "github",
      ids,
      FILES_PER_STEP,
      (chunk) => fetchFromGitHub(env, chunk),
      addTo(total.github),
    );
  };
  await part("sweep repos", async () => {
    const { repos, since } = await step.do("list repos", RETRY, async () => ({
      repos: await listRepos(env),
      since: Date.now(),
    }));
    await inChunks(
      step,
      "sweep",
      repos,
      REPOS_PER_STEP,
      (chunk) => sweepRepos(env, chunk, since),
      addTo(total.sweep),
    );
  });
  await part("mark stale", () =>
    // The time it is by then: files are saved hours into a slow run, and measured
    // from its start they would look fresh to the next one.
    step.do("mark stale", RETRY, () => markStale(env, Date.now())),
  );
  await part("find files", findAll);
  await part("fetch from GitHub", fetchAll);
  // A file that failed for the second time has to be looked for again, and one that
  // moved is then found the same night. Whatever else is left gets another try.
  await part("find moved files", findAll);
  await part("fetch moved files", fetchAll);
  await part("fetch from skills.sh", async () => {
    const ids = await step.do("list site files", RETRY, () =>
      listFilesToFetch(env, "sites"),
    );
    await inChunks(
      step,
      "site",
      ids,
      SITES_PER_STEP,
      (chunk) => fetchFromSkillsSh(env, chunk),
      addTo(total.sites),
    );
  });
  return total;
}

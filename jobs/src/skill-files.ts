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
import { addTo, inChunks, OutageError, RETRY, type Part } from "./steps";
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
  /** The second pass over GitHub. It starts from what the first left, so what is
   *  unanswered here is what waits for tomorrow. Null when GitHub was down. */
  again: { search: Counts<FindResult>; github: FetchResult } | null;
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
  const gitHubCounts = () => ({
    search: { found: 0, notFound: 0, unanswered: 0 },
    github: { changed: 0, unchanged: 0, failed: 0, unanswered: 0 },
  });
  const total: FilesResult = {
    sweep: { swept: 0, skipped: 0, changed: 0 },
    ...gitHubCounts(),
    again: null,
    sites: { changed: 0, unchanged: 0, failed: 0, unanswered: 0 },
  };
  let gitHubDown = false;
  const noteOutage = (e: unknown) => {
    if (e instanceof OutageError) gitHubDown = true;
    throw e;
  };
  const findAll = async (search: FilesResult["search"]) => {
    const sources = await step.do("list searches", RETRY, () =>
      listSourcesToSearch(env),
    );
    await inChunks(
      step,
      "find",
      sources,
      1,
      ([source]) => findFiles(env, source!),
      addTo(search),
    );
  };
  const fetchAll = async (github: FetchResult) => {
    const ids = await step.do("list GitHub files", RETRY, () =>
      listFilesToFetch(env, "github"),
    );
    await inChunks(
      step,
      "github",
      ids,
      FILES_PER_STEP,
      (chunk) => fetchFromGitHub(env, chunk),
      addTo(github),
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
  await part("find files", () => findAll(total.search).catch(noteOutage));
  await part("fetch from GitHub", () =>
    fetchAll(total.github).catch(noteOutage),
  );
  // A file that failed for the second time has to be looked for again, and one that
  // moved is then found the same night. Whatever else is left gets another try.
  // Not after an outage, which would make the rest of the job wait for hours more.
  if (!gitHubDown) {
    const again = (total.again = gitHubCounts());
    await part("find moved files", () => findAll(again.search));
    await part("fetch moved files", () => fetchAll(again.github));
  }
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

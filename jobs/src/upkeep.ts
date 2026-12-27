import type { WorkflowStep } from "cloudflare:workers";
import type { Env } from "./env";
import {
  applyIdentities,
  IDENTITIES_PER_STEP,
  identifyRepos,
  listReposToIdentify,
  type IdentityResult,
} from "./repo-identities";
import { addTo, inChunks, RETRY, type Part } from "./steps";
import {
  forgetOldSites,
  listSitesToProbe,
  probeSites,
  SITES_PER_PROBE_STEP,
  type ProbeCounts,
} from "./well-known";

export type UpkeepResult = {
  repos: IdentityResult & { identified: number; recounted: number };
  sites: ProbeCounts & { forgotten: number };
};

/** What Convex does once a week: which repos were renamed, how many copies a skill
 *  has, and what each website lists. A share of it every day here. */
export async function upkeep(
  env: Env,
  step: WorkflowStep,
  part: Part,
): Promise<UpkeepResult> {
  const repos = { checked: 0, unanswered: 0 };
  const sites = { withIndex: 0, withoutIndex: 0, unanswered: 0 };
  await part("repo identities", async () => {
    const { list, since } = await step.do(
      "list repos to check",
      RETRY,
      async () => {
        const since = Date.now();
        return { list: await listReposToIdentify(env, since), since };
      },
    );
    await inChunks(
      step,
      "identify",
      list,
      IDENTITIES_PER_STEP,
      (chunk) => identifyRepos(env, chunk, since),
      addTo(repos),
    );
  });
  // Apart, so it uses what was found even when the lookups gave up.
  const applied = await part("copies", () =>
    step.do("apply identities", RETRY, () => applyIdentities(env)),
  );
  const forgotten = await part("site indexes", async () => {
    const list = await step.do("list sites", RETRY, () =>
      listSitesToProbe(env, Date.now()),
    );
    await inChunks(
      step,
      "probe",
      list,
      SITES_PER_PROBE_STEP,
      (chunk) => probeSites(env, chunk),
      addTo(sites),
    );
    return step.do("forget old sites", RETRY, () => forgetOldSites(env));
  });
  return {
    repos: { ...repos, ...(applied ?? { identified: 0, recounted: 0 }) },
    sites: { ...sites, forgotten: forgotten ?? 0 },
  };
}

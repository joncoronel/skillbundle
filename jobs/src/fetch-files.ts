import {
  getSkillSyncData,
  SkillsApiAuthError,
  SkillsApiNotFoundError,
  SkillsApiRateLimitError,
  withTransientRetry,
  type SkillsAuth,
} from "../../convex/lib/skillsApi";
import { NonRetryableError } from "cloudflare:workflows";
import { GitHubNoAnswerError } from "../../convex/lib/github";
import type { Env } from "./env";
import { readRawFile } from "./raw-files";
import { saveFiles, type Fetched, type SaveResult } from "./save-files";
import { eachOf, GITHUB_WAIT_SECONDS } from "./steps";

export const FILES_PER_STEP = 25;
/** Few, because one folder too big for a Worker's memory loses its whole step. */
export const SITES_PER_STEP = 5;
/** A Worker opens six connections at once. */
const GITHUB_CONCURRENCY = 6;
/** Unanswered files are asked for again every day. After this long without one the
 *  file counts as failed, or a skill that never answers would stay listed forever:
 *  the 30 days a GitHub file can be left alone, and a week of tries. */
const GIVE_UP_MS = 37 * 86_400_000;

type Waiting = {
  id: number;
  source: string;
  skill_id: string;
  url: string;
  /** When its file was last fetched, or else when it was added. */
  since: number;
};
export type FetchResult = SaveResult & {
  /** No answer. Left waiting for the next pass. */
  unanswered: number;
};

/** Skills whose file has to be fetched, from GitHub or from skills.sh. */
export async function listFilesToFetch(
  env: Env,
  from: "github" | "sites",
): Promise<number[]> {
  const { results } = await env.DB.prepare(
    `SELECT id FROM skills
     WHERE needs_content_fetch = 1 AND is_delisted = 0
       AND CASE ?1 WHEN 'github'
         THEN instr(source, '/') > 0 AND skill_md_url <> ''
         ELSE instr(source, '/') = 0 END
     ORDER BY random()`,
  )
    .bind(from)
    .all<{ id: number }>();
  return results.map((r) => r.id);
}

const readWaiting = async (env: Env, ids: number[]) =>
  (
    await env.DB.prepare(
      `SELECT s.id, s.source, s.skill_id, s.skill_md_url AS url,
              coalesce(s.content_fetched_at, s.created_at) AS since
       FROM json_each(?1) j CROSS JOIN skills s ON s.id = j.value
       WHERE s.needs_content_fetch = 1 AND s.is_delisted = 0`,
    )
      .bind(JSON.stringify(ids))
      .all<Waiting>()
  ).results;

/** Downloads SKILL.md files from GitHub. */
export async function fetchFromGitHub(
  env: Env,
  ids: number[],
): Promise<FetchResult & { waitSeconds?: number }> {
  const fetched: Fetched[] = [];
  let unanswered = 0;
  let limited = false;
  await eachOf(await readWaiting(env, ids), GITHUB_CONCURRENCY, async (s) => {
    if (limited) return;
    try {
      const raw = await withTransientRetry(() =>
        readRawFile(s.url).catch((e: unknown) => {
          // Thrown past the retries, which would only add to the limit.
          if (e instanceof GitHubNoAnswerError && e.rateLimited) {
            throw new SkillsApiRateLimitError(GITHUB_WAIT_SECONDS);
          }
          throw e;
        }),
      );
      fetched.push({ id: s.id, file: raw === null ? null : { raw } });
    } catch (e) {
      if (e instanceof SkillsApiRateLimitError) {
        limited = true;
        return;
      }
      console.error(`No answer for ${s.source}/${s.skill_id}`, e);
      if (hasWaitedTooLong(s)) fetched.push({ id: s.id, file: null });
      else unanswered++;
    }
  });
  return {
    ...(await saveFiles(env, fetched)),
    unanswered,
    waitSeconds: limited ? GITHUB_WAIT_SECONDS : undefined,
  };
}

const hasWaitedTooLong = (s: Waiting) => Date.now() - s.since > GIVE_UP_MS;

/**
 * Gets the SKILL.md of skills that live on a website. Only skills.sh has those,
 * and its hash covers the skill's whole folder.
 *
 * One at a time, because it sends that whole folder, which can be many megabytes,
 * and each is saved before the next. Running out of memory then costs that skill
 * and the few after it in the step.
 */
export async function fetchFromSkillsSh(
  env: Env,
  ids: number[],
): Promise<FetchResult & { waitSeconds?: number }> {
  const auth: SkillsAuth = { oidcToken: null, apiKey: env.SKILLS_SH_API_KEY };
  const total = { changed: 0, unchanged: 0, failed: 0, unanswered: 0 };
  const save = async (fetched: Fetched) => {
    const { changed, unchanged, failed } = await saveFiles(env, [fetched]);
    total.changed += changed;
    total.unchanged += unchanged;
    total.failed += failed;
  };
  for (const s of await readWaiting(env, ids)) {
    let file: Fetched["file"] = null;
    try {
      const { hash, skillMdContents: raw } = await withTransientRetry(() =>
        getSkillSyncData(auth, s.source, s.skill_id),
      );
      if (raw && hash) file = { raw, hash };
    } catch (e) {
      if (e instanceof SkillsApiRateLimitError) {
        return { ...total, waitSeconds: e.retryAfterSeconds };
      }
      if (e instanceof SkillsApiAuthError) {
        throw new NonRetryableError(e.message);
      }
      if (!(e instanceof SkillsApiNotFoundError)) {
        console.error(`No answer for ${s.source}/${s.skill_id}`, e);
        if (!hasWaitedTooLong(s)) {
          total.unanswered++;
          continue;
        }
      }
    }
    await save({ id: s.id, file });
  }
  return total;
}

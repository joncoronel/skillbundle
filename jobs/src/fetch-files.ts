import {
  getSkillSyncData,
  SkillsApiAuthError,
  SkillsApiNotFoundError,
  SkillsApiRateLimitError,
  withTransientRetry,
  type SkillsAuth,
} from "../../convex/lib/skillsApi";
import { NonRetryableError } from "cloudflare:workflows";
import type { Env } from "./env";
import { saveFiles, type Fetched, type SaveResult } from "./save-files";
import { eachOf } from "./steps";

export const FILES_PER_STEP = 25;
/** A Worker opens six connections at once. */
const GITHUB_CONCURRENCY = 6;
/** skills.sh sends a skill's whole folder, which can be many megabytes. */
const SITE_CONCURRENCY = 2;
/** Too few to tell an outage from files that always fail. */
const OUTAGE_MIN = 10;

type Waiting = { id: number; source: string; skill_id: string; url: string };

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
         ELSE instr(source, '/') = 0 END`,
  )
    .bind(from)
    .all<{ id: number }>();
  return results.map((r) => r.id);
}

const readWaiting = async (env: Env, ids: number[]) =>
  (
    await env.DB.prepare(
      `SELECT s.id, s.source, s.skill_id, s.skill_md_url AS url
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
): Promise<SaveResult> {
  const fetched: Fetched[] = [];
  let unanswered = 0;
  await eachOf(await readWaiting(env, ids), GITHUB_CONCURRENCY, async (s) => {
    try {
      const raw = await withTransientRetry(async () => {
        const res = await fetch(s.url, { signal: AbortSignal.timeout(30_000) });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`${res.status} for ${s.url}`);
        return res.text();
      });
      fetched.push({ id: s.id, file: raw === null ? null : { raw } });
    } catch (e) {
      console.error(`No file for ${s.source}/${s.skill_id}`, e);
      unanswered++;
      fetched.push({ id: s.id, file: null });
    }
  });
  return save(env, fetched, unanswered);
}

/**
 * Gets the SKILL.md of skills that live on a website. Only skills.sh has those,
 * and its hash covers the skill's whole folder.
 */
export async function fetchFromSkillsSh(
  env: Env,
  ids: number[],
): Promise<SaveResult & { waitSeconds?: number }> {
  const auth: SkillsAuth = { oidcToken: null, apiKey: env.SKILLS_SH_API_KEY };
  const fetched: Fetched[] = [];
  let unanswered = 0;
  let waitSeconds: number | undefined;
  let refused: SkillsApiAuthError | undefined;
  await eachOf(await readWaiting(env, ids), SITE_CONCURRENCY, async (s) => {
    if (waitSeconds !== undefined || refused) return;
    try {
      const { hash, skillMdContents: raw } = await withTransientRetry(() =>
        getSkillSyncData(auth, s.source, s.skill_id),
      );
      fetched.push({ id: s.id, file: raw && hash ? { raw, hash } : null });
    } catch (e) {
      if (e instanceof SkillsApiRateLimitError) {
        waitSeconds = Math.max(waitSeconds ?? 0, e.retryAfterSeconds);
        return;
      }
      if (e instanceof SkillsApiAuthError) {
        refused = e;
        return;
      }
      if (!(e instanceof SkillsApiNotFoundError)) {
        console.error(`No file for ${s.source}/${s.skill_id}`, e);
        unanswered++;
      }
      fetched.push({ id: s.id, file: null });
    }
  });
  const result = await save(env, fetched, unanswered);
  if (refused) throw new NonRetryableError(refused.message);
  return { ...result, ...(waitSeconds !== undefined && { waitSeconds }) };
}

/** An outage must not count as every file having failed: twice, and they would
 *  all be looked for again. */
function save(env: Env, fetched: Fetched[], unanswered: number) {
  if (unanswered >= OUTAGE_MIN && unanswered === fetched.length) {
    throw new Error(`No answer for any of ${unanswered} files`);
  }
  return saveFiles(env, fetched);
}

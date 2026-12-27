import { NonRetryableError } from "cloudflare:workflows";
import {
  getSkillDetail,
  SkillsApiAuthError,
  SkillsApiNotFoundError,
  SkillsApiRateLimitError,
  withTransientRetry,
  type SkillsAuth,
} from "../../convex/lib/skillsApi";
import type { Env } from "./env";
import { eachOf, OUTAGE_MIN } from "./steps";
import { upsertSkills, type FeedSkill } from "./upsert-skills";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Off-list skills barely gain installs, so weekly is enough. The hour less
 *  absorbs jitter, or a skill refreshed at 07:00 would wait for the 8th day. */
const REFRESH_AFTER_MS = (7 * 24 - 1) * HOUR_MS;
/** These gain installs every day, and a week-old count shows. */
const POPULAR_INSTALLS = 500;
const POPULAR_REFRESH_AFTER_MS = 23 * HOUR_MS;
/** Calls a day, oldest first, so a long outage can't flood skills.sh. A normal day
 *  needs about 18,000, half an hour at the limit of 600 a minute: on Dec 26 2026,
 *  about 70,000 skills this job can ask for were off the list, 9,500 of them with
 *  500+ installs. */
export const MAX_REFRESH_PER_RUN = 25_000;
export const REFRESH_BATCH = 100;
const CONCURRENCY = 4;
export type RefreshResult = {
  refreshed: number;
  /** Not on skills.sh any more. Left unseen, so the 30-day limit takes them. */
  gone: number;
  /** Skills without an answer. */
  failedIds: number[];
};

/**
 * The skills no feed has listed lately, oldest first.
 *
 * Without this job every skill off the skills.sh list would be delisted after 30
 * days, and most of them are still live. Left out are skills skills.sh can't
 * answer for:
 * - Broken ones: their count there is stale. A site's skill never has a SKILL.md
 *   address, so for those only the failed fetch counts.
 * - A renamed repo's old name: its count is stale and too high.
 * - GitHub-only skills: fetching their file is what proves they are live.
 *
 * An official skill is marked seen every day by its own feed, which has no usable
 * count. One that wasn't seen again after that isn't on the leaderboard, so its
 * count is asked for here: daily when popular, else on one day of the week.
 */
export async function listUnseen(
  env: Env,
  now: number,
  /** When the official skills were marked seen, before the leaderboard was read. */
  officialSeenAt: number | null = null,
): Promise<{ ids: number[]; askedUpTo: number | null }> {
  const { results } = await env.DB.prepare(
    `SELECT id, last_seen_at FROM skills
     WHERE is_delisted = 0 AND is_github_only = 0
       AND (last_seen_at < CASE WHEN installs >= ?1 THEN ?2 ELSE ?3 END
         OR (curated_owner IS NOT NULL AND last_seen_at <= ?5
             AND (installs >= ?1 OR id % 7 = ?6)))
       AND has_content_fetch_error = 0 AND discovery_fail_count < 3
       AND (skill_md_url <> '' OR instr(source, '/') = 0)
       AND (repo_live_name IS NULL OR lower(repo_live_name) = lower(source))
     ORDER BY last_seen_at, id LIMIT ?4`,
  )
    .bind(
      POPULAR_INSTALLS,
      now - POPULAR_REFRESH_AFTER_MS,
      now - REFRESH_AFTER_MS,
      MAX_REFRESH_PER_RUN,
      officialSeenAt ?? 0,
      Math.floor(now / DAY_MS) % 7,
    )
    .all<{ id: number; last_seen_at: number }>();
  return {
    ids: results.map((r) => r.id),
    askedUpTo:
      results.length === MAX_REFRESH_PER_RUN
        ? results.at(-1)!.last_seen_at
        : null,
  };
}

/**
 * Asks skills.sh for each skill's count, which also marks it seen. `since` is
 * when the list was made: a skill seen after that is skipped, so repeating a
 * batch only asks for what is left.
 */
export async function refreshBatch(
  env: Env,
  ids: number[],
  { since, day }: { since: number; day: string },
): Promise<RefreshResult & { waitSeconds?: number }> {
  const { results: rows } = await env.DB.prepare(
    `SELECT s.id, s.source, s.skill_id, s.name, s.is_duplicate
     FROM json_each(?1) j CROSS JOIN skills s ON s.id = j.value
     WHERE s.is_delisted = 0 AND s.last_seen_at < ?2
     ORDER BY j.key`,
  )
    .bind(JSON.stringify(ids), since)
    .all<{
      id: number;
      source: string;
      skill_id: string;
      name: string;
      is_duplicate: number;
    }>();

  const auth: SkillsAuth = { oidcToken: null, apiKey: env.SKILLS_SH_API_KEY };
  const found: FeedSkill[] = [];
  let gone = 0;
  const failedIds: number[] = [];
  let waitSeconds: number | undefined;
  let refused: SkillsApiAuthError | undefined;
  await eachOf(rows, CONCURRENCY, async (row) => {
    if (waitSeconds !== undefined || refused) return;
    try {
      const { installs } = await withTransientRetry(() =>
        getSkillDetail(auth, row.source, row.skill_id),
      );
      found.push({
        source: row.source,
        skillId: row.skill_id,
        name: row.name,
        installs,
        isDuplicate: row.is_duplicate === 1,
      });
    } catch (e) {
      if (e instanceof SkillsApiRateLimitError) {
        waitSeconds = Math.max(waitSeconds ?? 0, e.retryAfterSeconds);
      } else if (e instanceof SkillsApiAuthError) {
        refused = e;
      } else if (e instanceof SkillsApiNotFoundError) {
        gone++;
      } else {
        failedIds.push(row.id);
        console.error(`Refresh failed: ${row.source}/${row.skill_id}`, e);
      }
    }
  });

  // Kept even when the batch then stops: those skills won't be asked for again.
  await upsertSkills(env.DB, found, { feed: "refresh", day });
  if (refused) throw new NonRetryableError(refused.message);
  if (failedIds.length >= OUTAGE_MIN && found.length + gone === 0) {
    throw new Error(
      `skills.sh answered for none of ${failedIds.length} skills`,
    );
  }
  return { refreshed: found.length, gone, failedIds, waitSeconds };
}

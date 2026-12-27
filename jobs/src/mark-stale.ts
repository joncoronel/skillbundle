import type { Env } from "./env";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Less than a day, because the daily run doesn't reach this at the same minute
 *  every day, and a skill that just missed it would wait for the next one. */
const DAILY_MS = 20 * HOUR_MS;

/**
 * Queues files by age. The port of Convex's `markStaleContent`, without the
 * audits: `listAuditsDue` (audits.ts) finds the old ones itself.
 *
 * - GitHub: 30 days, only a backstop for what `sweepRepos` can't see.
 * - GitHub-only: 7 days, because fetching the file is what proves such a skill is
 *   live, and unseen for 30 days delists it.
 * - A file that failed once: the next day. The second failure is what has it
 *   looked for again, so one that moved is found.
 * - Sites: daily. They have no file list, so this is all they have.
 * - No file found: 7 days, three times. A GitHub-only skill gets no new installs
 *   to reset that count, so it isn't limited.
 */
export async function markStale(
  env: Env,
  now: number,
): Promise<{ files: number; searches: number }> {
  const [files, searches] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE skills SET needs_content_fetch = 1
       WHERE is_delisted = 0 AND needs_content_fetch = 0
         AND (skill_md_url <> '' OR instr(source, '/') = 0)
         AND coalesce(content_fetched_at, 0) < CASE
           WHEN has_content_fetch_error = 1 OR instr(source, '/') = 0 THEN ?1
           WHEN is_github_only = 1 THEN ?2
           ELSE ?3 END`,
    ).bind(now - DAILY_MS, now - 7 * DAY_MS, now - 30 * DAY_MS),
    env.DB.prepare(
      `UPDATE skills SET needs_discovery = 1
       WHERE is_delisted = 0 AND needs_discovery = 0
         AND instr(source, '/') > 0 AND coalesce(skill_md_url, '') = ''
         AND (discovery_fail_count < 3 OR is_github_only = 1)
         AND coalesce(content_fetched_at, 0) < ?1`,
    ).bind(now - 7 * DAY_MS),
  ]);
  return { files: files!.meta.changes, searches: searches!.meta.changes };
}

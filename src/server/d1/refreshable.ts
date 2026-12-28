/**
 * The skills whose count the daily sync asks skills.sh for when the leaderboard doesn't
 * have them (jobs/src/refresh-unseen.ts). /dev counts the ones it hasn't reached for two
 * weeks, so both have to mean the same set. SQL, for a query on `skills`.
 */
export const REFRESHABLE = `is_delisted = 0 AND is_github_only = 0
  AND has_content_fetch_error = 0 AND discovery_fail_count < 3
  AND (skill_md_url <> '' OR instr(source, '/') = 0)
  AND (repo_live_name IS NULL OR lower(repo_live_name) = lower(source))`;

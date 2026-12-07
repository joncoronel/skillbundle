/**
 * Which skills get the paid enrichment steps: a Voyage embedding (repo
 * matching) and Jev category tags.
 *
 * The skills.sh all-time leaderboard grew from ~16k to ~93k rows between
 * Sep and Oct 2026, almost all of it long tail (measured Oct 2026: rank 16,000
 * has ~650 installs, rank 50,000 ~100, rank 80,000 ~47). Embedding and tagging
 * every row cost real money for skills that almost never make a useful repo
 * match, so only skills at or above the floor get them. ~500 installs keeps
 * roughly the top 19k, about the catalog the app was built around.
 *
 * Below the floor a skill is still synced, listed and keyword-searchable; it
 * just has no vector (so repo matching never returns it) and keeps whatever
 * tags it already had without being re-tagged.
 *
 * Exempt: GitHub-only rows (a user added them on purpose, quota-limited, and
 * their installs are never reported) and curated "Official" rows (a few
 * hundred, and their installs value is unreliable).
 *
 * The floor is applied by the workers (`embedSkillsBatch`, `tagSkillsBatch`),
 * which clear the flag on a below-floor row instead of spending a call on it,
 * and `upsertSkillsBatch` re-flags a skill whose installs cross it upward.
 * A skill that later falls below keeps what it has until its content changes.
 */
export const AI_MIN_INSTALLS = 500;

export function meetsAiFloor(skill: {
  installs: number;
  isGitHubOnly?: boolean;
  curatedOwner?: string;
}): boolean {
  return (
    skill.installs >= AI_MIN_INSTALLS ||
    (skill.isGitHubOnly ?? false) ||
    skill.curatedOwner !== undefined
  );
}

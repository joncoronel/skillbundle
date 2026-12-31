/**
 * Which skills get the paid enrichment steps: a Voyage embedding (similar skills and
 * repo matching) and category tags from Celeris (categorize.ts).
 *
 * The skills.sh all-time leaderboard grew from ~16k to ~93k rows between
 * Sep and Oct 2026, almost all of it long tail (measured Oct 2026: rank 16,000
 * has ~650 installs, rank 50,000 ~100, rank 80,000 ~47). Paying for every row
 * cost $24.50 that month, on an embedding model that has since been replaced.
 *
 * Repo matching stays at 500. It ranks by closeness, and installs count for little, so
 * with a tenth of the 39,000 smaller ones added, poor fits reached the top on several of
 * 20 repos (a JavaScript skill sixth for a Go project). Their vectors are in D1, where only
 * their own pages read them (jobs/src/vectors.ts).
 *
 * A vector costs about $0.00005 a skill and categories about $0.00003 (Dec 2026).
 * Categories were at 500 until a model ten times cheaper replaced Jev. At 100 installs, a
 * flood of skills nobody uses still costs nothing.
 *
 * Below its floor a skill is still synced, listed and keyword-searchable; it
 * just has no vector (so its similar skills are its category's most installed, or none
 * without one), or keeps whatever tags it already had without being re-tagged.
 *
 * Exempt: GitHub-only rows (a person added them on purpose, and their
 * installs are never reported) and curated "Official" rows (a few
 * hundred, and their installs value is unreliable).
 *
 * The floors are applied before the paid work (jobs/src/enrich.ts), which clears the
 * flag on a below-floor row instead of spending a call on it, and
 * jobs/src/upsert-skills.ts re-flags a skill whose installs cross one upward.
 * A skill that later falls below keeps what it has until its content changes.
 */
export const EMBED_MIN_INSTALLS = 100;
export const MATCH_MIN_INSTALLS = 500;
export const TAG_MIN_INSTALLS = 100;

/**
 * Ranks the skills a vector search found for a repo. Shared by Convex
 * (convex/recommendations.ts) and the site on D1 (src/server/d1/repo-match.ts).
 */

/** A skill the vector search returned, and how close it was. */
export interface MatchCandidate {
  name: string;
  source: string;
  skillId: string;
  description?: string;
  installs: number;
  curatedOwner?: string;
  worstAuditStatus?: string;
  worstAuditRiskLevel?: string;
  isDuplicate?: boolean;
  /** Cosine similarity. */
  score: number;
}

/**
 * A grouped recommendation row in the result list. Each group represents one
 * unique skill `name` and contains 1+ variants from different sources.
 *
 * Singleton groups (variantCount === 1) are rendered as the existing skill
 * row in the UI. Multi-variant groups are rendered as a collapsible row that
 * expands to show all variants.
 */
export interface GroupedRecommendation {
  name: string;
  /** True total count of variants in the candidate pool, even if `variants` is capped. */
  variantCount: number;
  /**
   * Variants of this skill from different sources. Sorted by install count
   * descending. Capped at MAX_VARIANTS_PER_GROUP entries — if `variantCount`
   * exceeds the cap, the trailing entries are dropped.
   */
  variants: Array<{
    source: string;
    skillId: string;
    description?: string;
    installs: number;
    /** Curated/official owner slug, when the variant is an official skill. */
    curatedOwner?: string;
    worstAuditStatus?: string;
    worstAuditRiskLevel?: string;
  }>;
  /**
   * Repo packages whose names literally appear in this group's name or
   * descriptions — the lexical slice of the match, surfaced as the row's
   * "matches: …" reason. Empty/absent = the match is purely semantic
   * (embedding similarity), which the results header explains.
   */
  matchedPackages?: string[];
}

// Final number of GROUPS returned to the frontend (not entries — a single
// group can contain multiple variants behind a collapsible).
const RESULT_LIMIT = 60;

// Cap on how many variants ship per group. Beyond this, the long tail of
// forks isn't useful and just inflates the response payload. The frontend
// shows "showing N of M versions" when this cap kicks in.
const MAX_VARIANTS_PER_GROUP = 10;

/**
 * Grouping pass — collapse same-name variants into one row each.
 *
 * Popular skills are forked verbatim into many repos' agent-skills folders,
 * producing 10-20+ rows with the same name from different sources. Without
 * grouping, those variants each take a slot in the top RESULT_LIMIT, crowding
 * out genuinely different skills. So every candidate is grouped by exact name.
 *
 * A group inherits the MAX composite score across its variants, so it benefits
 * from BOTH its best vector-similarity match AND its most popular member.
 *
 * Inside a group: install count descending. Once the user has decided "I want
 * this concept," install count is the most useful trust signal for picking
 * which version to install.
 */
export function rankMatches(
  packages: readonly string[],
  candidates: readonly MatchCandidate[],
): GroupedRecommendation[] {
  const packageSet = packages.map((p) => p.toLowerCase());

  // The composite score of a single variant.
  //
  // Uses multiplicative bonuses so everything scales with the underlying
  // vector relevance. An off-topic skill can't vault over relevant skills
  // no matter how many packages it mentions or how popular it is — its
  // low vector score keeps it low even after multipliers.
  //
  // Package multiplier — rewards skills whose name/description mentions
  // exact packages from the repo. Log-scaled so matches have diminishing
  // returns (1 match is a lot, 10th match is barely extra):
  //   1 match   → 1.03x
  //   3 matches → 1.06x
  //   7 matches → 1.09x
  //   15 matches→ 1.12x
  //   30 matches→ 1.15x
  //
  // Popularity multiplier — rewards skills with higher install counts:
  //   100 installs    → 1.10x
  //   1,000 installs  → 1.15x
  //   10,000 installs → 1.20x
  //   100,000 installs→ 1.25x
  function computeScore(candidate: MatchCandidate) {
    const haystack =
      `${candidate.name} ${candidate.description ?? ""}`.toLowerCase();
    // Collect the actual matching package names (not just a count) — they
    // double as the row's user-facing "matches: …" reason.
    const matchedPackages = packageSet.filter(
      (pkg) => pkg.length >= 4 && haystack.includes(pkg),
    );
    const packageMultiplier = 1 + 0.03 * Math.log2(matchedPackages.length + 1);
    const popMultiplier = 1 + 0.05 * Math.log10(candidate.installs + 1);
    return {
      score: candidate.score * packageMultiplier * popMultiplier,
      matchedPackages,
    };
  }

  interface PendingGroup {
    name: string;
    score: number;
    // Union of every variant's lexical package matches (insertion-ordered).
    matchedPackages: Set<string>;
    variants: GroupedRecommendation["variants"];
  }
  const groupsByName = new Map<string, PendingGroup>();

  for (const candidate of candidates) {
    // Drop fork/copy duplicates from recommendation results — the user
    // expects to see the canonical skill, not a re-uploaded clone of it.
    if (candidate.isDuplicate) continue;

    const variant = {
      source: candidate.source,
      skillId: candidate.skillId,
      description: candidate.description,
      installs: candidate.installs,
      curatedOwner: candidate.curatedOwner,
      worstAuditStatus: candidate.worstAuditStatus,
      worstAuditRiskLevel: candidate.worstAuditRiskLevel,
    };
    const { score, matchedPackages } = computeScore(candidate);

    const existing = groupsByName.get(candidate.name);
    if (existing === undefined) {
      groupsByName.set(candidate.name, {
        name: candidate.name,
        score,
        matchedPackages: new Set(matchedPackages),
        variants: [variant],
      });
    } else {
      existing.variants.push(variant);
      for (const pkg of matchedPackages) existing.matchedPackages.add(pkg);
      existing.score = Math.max(existing.score, score);
    }
  }

  return Array.from(groupsByName.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, RESULT_LIMIT)
    .map((group) => ({
      name: group.name,
      variantCount: group.variants.length,
      variants: group.variants
        .sort((a, b) => b.installs - a.installs)
        .slice(0, MAX_VARIANTS_PER_GROUP),
      // Cap the user-facing match reason at 3 — one is a lot already.
      matchedPackages: Array.from(group.matchedPackages).slice(0, 3),
    }));
}

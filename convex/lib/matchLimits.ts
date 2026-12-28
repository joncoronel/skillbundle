import { ANON_DAILY_ANALYSES, ANON_LIMIT } from "../../src/lib/repo-match";

/**
 * Repo matching's limits, all per visitor. Shared by Convex (convex/rateLimits.ts,
 * whose header says why they are what they are) and the site on D1
 * (src/server/d1/match-limits.ts).
 *
 * Each is a token bucket: it holds `rate` and refills that much over `period`.
 */

export type MatchLimit =
  "repoAnalysis" | "repoAnalysisAnonymous" | "repoAnalysisDaily";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const MATCH_LIMITS: Record<
  MatchLimit,
  {
    rate: number;
    period: number;
    message: string;
    /** What the UI matches on (MATCH_CODES in src/lib/repo-match.ts). */
    code: string;
  }
> = {
  // Uncached repo analyses.
  repoAnalysis: {
    rate: 10,
    period: MINUTE,
    message:
      "You're going faster than we can keep up. Wait a minute and try again.",
    code: "rate_limited",
  },
  // The daily allowance: runs that produced results.
  repoAnalysisAnonymous: {
    rate: ANON_DAILY_ANALYSES,
    period: DAY,
    message: `You've used your ${ANON_DAILY_ANALYSES} repo matches for today.`,
    code: ANON_LIMIT,
  },
  // Every fresh attempt, success or not. The allowance skips errors, so this
  // is what bounds misses on the shared GitHub token.
  repoAnalysisDaily: {
    rate: 20,
    period: DAY,
    message: "You've tried a lot of repos today. Try again tomorrow.",
    code: "rate_limited",
  },
};

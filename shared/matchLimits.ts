import {
  ANON_DAILY_ANALYSES,
  ANON_LIMIT,
  type MatchCode,
} from "../src/lib/repo-match";

/**
 * The limits of repo matching and of adding a skill. A match costs money or spends a
 * shared budget: GitHub on the server token, and Voyage embeddings.
 * src/server/d1/match-limits.ts enforces them.
 *
 * Every limit is per visitor, keyed by an HMAC of the IP. Only work that costs
 * something is charged: a match served from cache is free, and
 * `repoAnalysisAnonymous`, the daily allowance, counts only runs that produced results.
 *
 * **No app-wide limits.** There was one (300 an hour across everyone, to protect the
 * GitHub token the sync runs on) and it was removed before launch. A limit everyone
 * shares is itself a way to lock everyone out. Running out of GitHub budget is the
 * milder failure, since GitHub refuses for at most an hour and every caller already
 * copes with that. The sync's budget should be protected by a separate token
 * (TODO.md), not by a counter here.
 *
 * Each is a token bucket: it holds `rate` and refills that much over `period`. Not a
 * fixed window, where a burst across the boundary gets double the allowance.
 */

export type MatchLimit =
  | "repoAnalysis"
  | "repoAnalysisAnonymous"
  | "repoAnalysisDaily"
  | "skillLookup"
  | "skillRequest";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const MATCH_LIMITS: Record<
  MatchLimit,
  {
    rate: number;
    period: number;
    message: string;
    /** What the UI matches on. */
    code: MatchCode;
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
  // Adding a skill (/add): reading a repo's skills, then asking for them.
  skillLookup: {
    rate: 30,
    period: DAY,
    message: "You've looked at a lot of repos today. Try again tomorrow.",
    code: "rate_limited",
  },
  skillRequest: {
    rate: 10,
    period: DAY,
    message: "You've added a lot today. Try again tomorrow.",
    code: "rate_limited",
  },
};

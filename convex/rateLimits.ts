/**
 * Rate limits for repo matching, whose work costs money or spends a shared
 * budget: GitHub resolution on the server token and Voyage embeddings. Built on
 * @convex-dev/rate-limiter.
 *
 * Every limit is per visitor, keyed by an HMAC of the IP from the site's server
 * function (src/server/repo-match.ts; raw IPs never reach Convex). Only work
 * that actually costs something is charged: a match served from cache is free
 * (recommendations.ts), and `repoAnalysisAnonymous`, the daily allowance, counts
 * only runs that produced results.
 *
 * **No app-wide limits.** There was one (`sharedGitHub`, 300 an hour across
 * everyone, to protect the GitHub token the sync runs on) and it was removed
 * before launch. A limit everyone shares is itself a way to lock everyone out.
 * Running out of GitHub budget is the milder failure, since GitHub refuses for
 * at most an hour and every caller already degrades on that. Isolating the
 * sync's budget belongs to a separate token (TODO.md), not to a counter here.
 *
 * The component never prunes, so `pruneStale` (daily cron) deletes rows over
 * a week old, which the privacy page promises. That clears every limit, which
 * is safe because they all refill within a day.
 *
 * Token buckets rather than fixed windows: a fixed window without a `start`
 * gets a random boundary per key, and a burst straddling it gets double the
 * allowance. A bucket has no boundary to straddle.
 *
 * Enforced through the mutations below rather than from each action, so a
 * request that passes one check and fails the next rolls back both.
 */

import { DAY, RateLimiter } from "@convex-dev/rate-limiter";
import { ConvexError, v, type Infer } from "convex/values";
import { components } from "./_generated/api";
import {
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "./_generated/server";
import { MATCH_LIMITS, type MatchLimit } from "./lib/matchLimits";

const bucket = (name: MatchLimit) => {
  const { rate, period } = MATCH_LIMITS[name];
  return { kind: "token bucket" as const, rate, period, capacity: rate };
};

export const rateLimiter = new RateLimiter(components.rateLimiter, {
  repoAnalysis: bucket("repoAnalysis"),
  repoAnalysisAnonymous: bucket("repoAnalysisAnonymous"),
  repoAnalysisDaily: bucket("repoAnalysisDaily"),
});

const rateLimitName = v.union(
  v.literal("repoAnalysis"),
  v.literal("repoAnalysisAnonymous"),
  v.literal("repoAnalysisDaily"),
);

const checkValidator = v.object({
  name: rateLimitName,
  key: v.string(),
});

function refuse(name: MatchLimit, retryAfter: number | undefined): never {
  const { code, message } = MATCH_LIMITS[name];
  throw new ConvexError({ code, message, retryAfter });
}

async function consume(
  ctx: MutationCtx,
  checks: Infer<typeof checkValidator>[],
): Promise<void> {
  for (const { name, key } of checks) {
    const { ok, retryAfter } = await rateLimiter.limit(ctx, name, { key });
    if (!ok) refuse(name, retryAfter);
  }
}

/**
 * Consume one unit from each listed limit for its key, in order. Throws
 * `ConvexError({ code, message, retryAfter })` on the first one that's out
 * (the codes and texts are in lib/matchLimits.ts), and the rollback
 * returns anything consumed before it.
 */
export const enforce = internalMutation({
  args: { checks: v.array(checkValidator) },
  returns: v.null(),
  handler: async (ctx, { checks }) => {
    await consume(ctx, checks);
    return null;
  },
});

/** Throws as `enforce` does if one unit wouldn't be allowed now, but consumes nothing
 *  (charge-after-success). */
export const check = internalQuery({
  args: checkValidator,
  returns: v.null(),
  handler: async (ctx, { name, key }) => {
    const { ok, retryAfter } = await rateLimiter.check(ctx, name, { key });
    if (!ok) refuse(name, retryAfter);
    return null;
  },
});

/** Delete rate-limit rows over a week old, hashed visitor IPs included. */
export const pruneStale = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await ctx.runMutation(components.rateLimiter.lib.clearAll, {
      before: Date.now() - 7 * DAY,
    });
    return null;
  },
});

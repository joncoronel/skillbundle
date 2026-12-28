import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  type ActionCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { v, ConvexError } from "convex/values";
import type { TreeScanResult } from "./github";
import {
  MATCH_CACHE_TTL_MS,
  matchRepo,
  type AnalyzeRepoResult,
  type MatchBackend,
} from "./lib/repoMatch";
import { secretMatches } from "./lib/sharedSecret";

// ---------------------------------------------------------------------------
// Tree scan ↔ cache encoding
// ---------------------------------------------------------------------------
// The githubTreeCache schema stores `dependencyFilePaths: string[]`. We pack
// the full TreeScanResult into this array using prefixed entries so a 304
// cache hit can restore the scan without re-fetching the tree.

function encodeScanForCache(scan: TreeScanResult): string[] {
  return [
    ...scan.configFiles.map((p) => `c:${p}`),
    ...scan.workspacePackageJsonPaths.map((p) => `w:${p}`),
    ...scan.depFiles.map((p) => `d:${p}`),
    ...(scan.readmePath ? [`r:${scan.readmePath}`] : []),
  ];
}

function decodeCachedScan(encoded: string[]): TreeScanResult {
  const configFiles: string[] = [];
  const workspacePackageJsonPaths: string[] = [];
  const depFiles: string[] = [];
  let readmePath: string | null = null;

  for (const entry of encoded) {
    const prefix = entry.slice(0, 2);
    const path = entry.slice(2);
    switch (prefix) {
      case "c:":
        configFiles.push(path);
        break;
      case "w:":
        workspacePackageJsonPaths.push(path);
        break;
      case "d:":
        depFiles.push(path);
        break;
      case "r:":
        readmePath = path;
        break;
    }
  }

  return { configFiles, workspacePackageJsonPaths, depFiles, readmePath };
}

// ---------------------------------------------------------------------------
// Repo fingerprint cache
// ---------------------------------------------------------------------------

export const getCachedFingerprint = internalQuery({
  args: { cacheKey: v.string() },
  handler: async (ctx, { cacheKey }) => {
    const entry = await ctx.db
      .query("repoFingerprintCache")
      .withIndex("by_cacheKey", (q) => q.eq("cacheKey", cacheKey))
      .unique();
    if (!entry) return null;
    if (Date.now() - entry.cachedAt > MATCH_CACHE_TTL_MS) return null;
    return {
      fingerprint: entry.fingerprint,
      embedding: entry.embedding,
      recommendations: entry.recommendations ?? null,
    };
  },
});

export const setCachedFingerprint = internalMutation({
  args: {
    cacheKey: v.string(),
    fingerprint: v.object({
      packages: v.array(v.string()),
      configFiles: v.array(v.string()),
      languages: v.array(v.string()),
      description: v.optional(v.string()),
      topics: v.array(v.string()),
      readmeExcerpt: v.optional(v.string()),
    }),
    embedding: v.array(v.float64()),
  },
  handler: async (ctx, { cacheKey, fingerprint, embedding }) => {
    const existing = await ctx.db
      .query("repoFingerprintCache")
      .withIndex("by_cacheKey", (q) => q.eq("cacheKey", cacheKey))
      .unique();

    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        fingerprint,
        embedding,
        cachedAt: now,
        recommendations: undefined,
      });
    } else {
      await ctx.db.insert("repoFingerprintCache", {
        cacheKey,
        fingerprint,
        embedding,
        cachedAt: now,
      });
    }
  },
});

// Action + batch mutation so the daily cleanup keeps chewing through expired
// rows if more than one batch has accumulated, without risking a single
// mutation's write limit.
export const cleanupExpiredFingerprintCache = internalAction({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - MATCH_CACHE_TTL_MS;
    while (true) {
      const deleted: number = await ctx.runMutation(
        internal.recommendations.cleanupExpiredFingerprintCacheBatch,
        { cutoff },
      );
      if (deleted === 0) break;
    }
  },
});

export const cleanupExpiredFingerprintCacheBatch = internalMutation({
  args: { cutoff: v.number() },
  handler: async (ctx, { cutoff }) => {
    const expired = await ctx.db
      .query("repoFingerprintCache")
      .filter((q) => q.lt(q.field("cachedAt"), cutoff))
      .take(100);

    for (const entry of expired) {
      await ctx.db.delete(entry._id);
    }
    return expired.length;
  },
});

export const setCachedRecommendations = internalMutation({
  args: {
    cacheKey: v.string(),
    recommendations: v.array(
      v.object({
        name: v.string(),
        variantCount: v.number(),
        variants: v.array(
          v.object({
            source: v.string(),
            skillId: v.string(),
            description: v.optional(v.string()),
            installs: v.number(),
            curatedOwner: v.optional(v.string()),
            worstAuditStatus: v.optional(v.string()),
            worstAuditRiskLevel: v.optional(v.string()),
          }),
        ),
        matchedPackages: v.optional(v.array(v.string())),
      }),
    ),
  },
  handler: async (ctx, { cacheKey, recommendations }) => {
    const existing = await ctx.db
      .query("repoFingerprintCache")
      .withIndex("by_cacheKey", (q) => q.eq("cacheKey", cacheKey))
      .unique();

    // No-op if the row was deleted between setCachedFingerprint and this call.
    // The next analyzeRepo request will rebuild everything from scratch.
    if (existing) {
      await ctx.db.patch(existing._id, { recommendations });
    }
  },
});

// ---------------------------------------------------------------------------
// Public action: analyze a GitHub repo and return ranked skill recommendations
// ---------------------------------------------------------------------------

// Vector search candidate pool. Wide because the ranking collapses same-name
// variants into single rows, and we want enough headroom so popular skills are
// likely to be in the pool. Convex's vectorSearch has a hard limit of 256.
const SEARCH_LIMIT = 250;

/**
 * Repo matching, called only by the site's server function
 * (`src/server/repo-match.ts`), which checks a Turnstile token and
 * turns the IP into `visitorKey`. `secret` (REPO_MATCH_SECRET) stops direct
 * calls with made-up keys. Public repos only. The matching itself is
 * `matchRepo` (lib/repoMatch.ts), which the site also runs on D1.
 */
export const analyzeRepoAnonymous = action({
  args: { repoUrl: v.string(), visitorKey: v.string(), secret: v.string() },
  handler: async (
    ctx,
    { repoUrl, visitorKey, secret },
  ): Promise<AnalyzeRepoResult> => {
    if (!secretMatches(secret, process.env.REPO_MATCH_SECRET)) {
      throw new ConvexError({ code: "unauthorized" });
    }
    // A hex SHA-256 HMAC; anything else would litter the rate limiter.
    if (!/^[0-9a-f]{64}$/.test(visitorKey)) {
      throw new ConvexError({ code: "invalid_visitor_key" });
    }
    return await matchRepo(repoUrl, convexBackend(ctx, visitorKey));
  },
});

function convexBackend(ctx: ActionCtx, visitorKey: string): MatchBackend {
  const allowance = {
    name: "repoAnalysisAnonymous" as const,
    key: visitorKey,
  };
  return {
    async checkAllowance() {
      await ctx.runQuery(internal.rateLimits.check, allowance);
    },
    async chargeAllowance() {
      await ctx.runMutation(internal.rateLimits.enforce, {
        checks: [allowance],
      });
    },
    async chargeAttempt() {
      await ctx.runMutation(internal.rateLimits.enforce, {
        // Per-minute first, so a loop is slowed before it spends the day.
        checks: [
          { name: "repoAnalysis", key: `visitor:${visitorKey}` },
          { name: "repoAnalysisDaily", key: `visitor:${visitorKey}` },
        ],
      });
    },
    async read(repo) {
      const [tree, match] = await Promise.all([
        ctx.runQuery(internal.githubCache.getTreeCache, { repo }),
        ctx.runQuery(internal.recommendations.getCachedFingerprint, {
          cacheKey: repo,
        }),
      ]);
      return {
        tree: tree && {
          branch: tree.branch,
          etag: tree.etag,
          scan: decodeCachedScan(tree.dependencyFilePaths),
        },
        match,
      };
    },
    async save(repo, { fingerprint, embedding, tree }) {
      await ctx.runMutation(internal.recommendations.setCachedFingerprint, {
        cacheKey: repo,
        fingerprint,
        embedding,
      });
      if (!tree) return;
      await ctx.runMutation(internal.githubCache.setTreeCache, {
        repo,
        branch: tree.branch,
        etag: tree.etag,
        dependencyFilePaths: encodeScanForCache(tree.scan),
      });
    },
    async saveRecommendations(repo, recommendations) {
      await ctx.runMutation(internal.recommendations.setCachedRecommendations, {
        cacheKey: repo,
        recommendations,
      });
    },
    async search(embedding) {
      // Returns embedding-row ids with cosine scores. The summaries point back at
      // those ids, so the ~12 KB embedding rows themselves are never read.
      const results = await ctx.vectorSearch(
        "skillEmbeddings",
        "by_embedding",
        {
          vector: embedding,
          limit: SEARCH_LIMIT,
          filter: (q) => q.eq("isDelisted", false),
        },
      );
      if (results.length === 0) return [];
      const entries = await ctx.runQuery(
        internal.skills.getSummariesByEmbeddingIds,
        { ids: results.map((r) => r._id) },
      );
      const summaries = new Map(
        entries.map((e) => [e.skillEmbeddingId, e.summary]),
      );
      return results.flatMap(({ _id, _score }) => {
        const summary = summaries.get(_id);
        return summary ? [{ ...summary, score: _score }] : [];
      });
    },
  };
}

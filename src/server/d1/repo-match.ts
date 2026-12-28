import {
  MATCH_CACHE_TTL_MS,
  type CachedMatch,
  type CachedTree,
  type MatchBackend,
} from "@convex/lib/repoMatch";
import type { MatchCandidate } from "@convex/lib/repoRanking";
import { present, type Raw } from "./catalog";
import type { Database, VectorIndex } from "./database";
import { charge, check } from "./match-limits";

/** The most Vectorize returns. Convex looks at 250, which hardly changes the ranking:
 *  on 30 repos (Dec 27 2026), 9.9 of the first 10 rows were the same. */
const SEARCH_LIMIT = 100;
/** The most `getByIds` takes. Its docs don't say so; 100 at once was refused. */
const IDS_LIMIT = 20;

/** What repo matching (convex/lib/repoMatch.ts) stores and searches, on Cloudflare. */
export function d1MatchBackend(
  db: Database,
  vectors: VectorIndex,
  visitor: string,
): MatchBackend {
  return {
    checkAllowance: () => check(db, ["repoAnalysisAnonymous"], visitor),
    chargeAllowance: () => charge(db, ["repoAnalysisAnonymous"], visitor),
    // Per-minute first, so its message is the one a loop sees.
    chargeAttempt: () =>
      charge(db, ["repoAnalysis", "repoAnalysisDaily"], visitor),

    async read(repo) {
      const row = await db
        .prepare(
          `SELECT branch, etag, scan, fingerprint, embedding, recommendations,
                  cached_at AS cachedAt
           FROM repo_match_cache WHERE repo = ?1`,
        )
        .bind(repo)
        .first<{
          branch: string;
          etag: string | null;
          scan: string;
          fingerprint: string;
          embedding: string;
          recommendations: string | null;
          cachedAt: number;
        }>();
      if (!row) return { tree: null, match: null };
      const tree: CachedTree | null = row.etag
        ? { branch: row.branch, etag: row.etag, scan: JSON.parse(row.scan) }
        : null;
      const match: CachedMatch | null =
        Date.now() - row.cachedAt > MATCH_CACHE_TTL_MS
          ? null
          : {
              fingerprint: JSON.parse(row.fingerprint),
              embedding: JSON.parse(row.embedding),
              recommendations:
                row.recommendations && JSON.parse(row.recommendations),
            };
      return { tree, match };
    },

    async save(repo, { fingerprint, embedding, tree }) {
      await db
        .prepare(
          `INSERT INTO repo_match_cache
             (repo, branch, etag, scan, fingerprint, embedding, cached_at)
           VALUES (?1, coalesce(?2, ''), ?3, coalesce(?4, ''), ?5, ?6, ?7)
           ON CONFLICT (repo) DO UPDATE SET
             branch = coalesce(?2, branch), etag = coalesce(?3, etag),
             scan = coalesce(?4, scan), fingerprint = ?5, embedding = ?6,
             recommendations = NULL, cached_at = ?7`,
        )
        .bind(
          repo,
          tree?.branch ?? null,
          tree?.etag ?? null,
          tree ? JSON.stringify(tree.scan) : null,
          JSON.stringify(fingerprint),
          JSON.stringify(embedding),
          Date.now(),
        )
        .all();
    },

    async saveRecommendations(repo, recommendations) {
      await db
        .prepare(
          `UPDATE repo_match_cache SET recommendations = ?2 WHERE repo = ?1`,
        )
        .bind(repo, JSON.stringify(recommendations))
        .all();
    },

    search: (embedding) => nearestSkills(db, vectors, embedding),
  };
}

async function nearestSkills(
  db: Database,
  index: VectorIndex,
  embedding: number[],
): Promise<MatchCandidate[]> {
  const found = await nearest(index, embedding);
  // A vector can outlive its skill's listing until the jobs delete it.
  const { results } = await db
    .prepare(
      `SELECT source, skill_id AS skillId, name, description, installs,
              curated_owner AS curatedOwner,
              worst_audit_status AS worstAuditStatus,
              worst_audit_risk_level AS worstAuditRiskLevel,
              is_duplicate AS isDuplicate, j.value ->> 'score' AS score
       FROM json_each(?1) j CROSS JOIN skills s ON s.id = j.value ->> 'id'
       WHERE is_delisted = 0 ORDER BY j.key`,
    )
    .bind(JSON.stringify(found))
    .all<Raw<MatchCandidate>>();
  return results.map((row) => ({
    source: row.source,
    skillId: row.skillId,
    name: row.name,
    description: present(row.description),
    installs: row.installs,
    curatedOwner: present(row.curatedOwner),
    worstAuditStatus: present(row.worstAuditStatus),
    worstAuditRiskLevel: present(row.worstAuditRiskLevel),
    isDuplicate: row.isDuplicate === 1,
    score: row.score,
  }));
}

/**
 * The nearest skills' ids with their exact cosine similarity, best first.
 *
 * Vectorize finds them by rounded scores, and those alone put the rows in a visibly
 * different order: 8.4 of the first 10 were right, against 9.9 with the exact ones. It
 * gives exact scores itself only for 50 at a time. So this fetches the vectors and
 * works them out, which takes about 0.3 seconds.
 */
async function nearest(
  index: VectorIndex,
  embedding: number[],
): Promise<{ id: number; score: number }[]> {
  const { matches } = await index.query(embedding, { topK: SEARCH_LIMIT });
  const ids = matches.map((m) => m.id);
  const batches = [];
  for (let i = 0; i < ids.length; i += IDS_LIMIT) {
    batches.push(index.getByIds(ids.slice(i, i + IDS_LIMIT)));
  }
  const vectors = (await Promise.all(batches)).flat();
  return vectors
    .map(({ id, values }) => ({
      id: Number(id),
      score: cosine(embedding, values),
    }))
    .sort((a, b) => b.score - a.score);
}

function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let product = 0;
  let lengthA = 0;
  let lengthB = 0;
  for (let i = 0; i < a.length; i++) {
    product += a[i] * b[i];
    lengthA += a[i] * a[i];
    lengthB += b[i] * b[i];
  }
  return product / Math.sqrt(lengthA * lengthB);
}

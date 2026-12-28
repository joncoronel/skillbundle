import { MATCH_LIMITS, type MatchLimit } from "@shared/matchLimits";
import type { MatchCode } from "@/lib/repo-match";
import type { Database } from "./database";

/**
 * Repo matching's per-visitor limits, in D1. What they are is in
 * shared/matchLimits.ts. jobs/src/match-cleanup.ts deletes the rows, hashed visitor
 * IPs included.
 */

/** A limit said no. `code` and `message` are for the visitor. */
export class MatchRefusal extends Error {
  readonly code: MatchCode;
  constructor(limit: MatchLimit) {
    super(MATCH_LIMITS[limit].message);
    this.name = "MatchRefusal";
    this.code = MATCH_LIMITS[limit].code;
  }
}

/** Each bucket asked for, and what is in it now. A visitor without a row has a full one. */
const BUCKETS = `
  WITH buckets AS (
    SELECT j.key AS i, j.value ->> 'key' AS key,
           min(j.value ->> 'rate',
               coalesce(l.tokens + (?2 - l.updated_at) * (j.value ->> 'perMs'),
                        j.value ->> 'rate')) AS tokens
    FROM json_each(?1) j LEFT JOIN rate_limits l ON l.key = j.value ->> 'key')`;

const asked = (limits: readonly MatchLimit[], visitor: string) =>
  JSON.stringify(
    limits.map((name) => {
      const { rate, period } = MATCH_LIMITS[name];
      return { key: `${name}:${visitor}`, rate, perMs: rate / period };
    }),
  );

/**
 * Takes one from each limit, or from none of them and throws for the first that is
 * out. One statement, and D1 runs one at a time, so parallel requests can't both take
 * the last.
 */
export async function charge(
  db: Database,
  limits: readonly MatchLimit[],
  visitor: string,
  now = Date.now(),
): Promise<void> {
  const { results } = await db
    .prepare(
      `${BUCKETS}
       INSERT INTO rate_limits (key, tokens, updated_at, created_at)
       SELECT key, tokens - 1, ?2, ?2 FROM buckets
       WHERE NOT EXISTS (SELECT 1 FROM buckets WHERE tokens < 1)
       ON CONFLICT (key) DO UPDATE
         SET tokens = excluded.tokens, updated_at = excluded.updated_at
       RETURNING key`,
    )
    .bind(asked(limits, visitor), now)
    .all<{ key: string }>();
  if (results.length === 0) await check(db, limits, visitor, now);
}

/** Throws as `charge` would, but takes nothing. */
export async function check(
  db: Database,
  limits: readonly MatchLimit[],
  visitor: string,
  now = Date.now(),
): Promise<void> {
  const out = await db
    .prepare(
      `${BUCKETS} SELECT i FROM buckets WHERE tokens < 1 ORDER BY i LIMIT 1`,
    )
    .bind(asked(limits, visitor), now)
    .first<{ i: number }>();
  if (out) throw new MatchRefusal(limits[out.i]);
}

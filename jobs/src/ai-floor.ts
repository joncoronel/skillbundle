import { AI_MIN_INSTALLS } from "../../convex/lib/aiFloor";
import type { Env } from "./env";
import { deleteVectors } from "./vectors";

/** `meetsAiFloor` in SQL. Why there is a floor: convex/lib/aiFloor.ts. */
const MEETS_FLOOR = `(installs >= ${AI_MIN_INSTALLS} OR is_github_only = 1
  OR curated_owner IS NOT NULL)`;

const DROP_BATCH = 500;

/** Skills waiting for a vector or for categories, in random order (steps.ts). */
export async function listWaiting(
  env: Env,
  flag: "needs_embedding" | "needs_tagging",
): Promise<number[]> {
  const { results } = await env.DB.prepare(
    `SELECT id FROM skills
     WHERE ${flag} = 1 AND is_delisted = 0 AND ${MEETS_FLOOR}
     ORDER BY random()`,
  ).all<{ id: number }>();
  return results.map((r) => r.id);
}

/**
 * Takes skills under the floor out of both queues. Tags stay, since they cost
 * nothing. A vector goes: it describes the file before this change. Call it until
 * it returns 0.
 */
export async function dropBelowFloor(env: Env): Promise<number> {
  const { results } = await env.DB.prepare(
    `SELECT id, needs_embedding = 1 AND has_embedding = 1 AS has_old_vector
     FROM skills
     WHERE (needs_embedding = 1 OR needs_tagging = 1) AND NOT ${MEETS_FLOOR}
     LIMIT ${DROP_BATCH}`,
  ).all<{ id: number; has_old_vector: number }>();
  if (results.length === 0) return 0;
  await deleteVectors(
    env,
    results.filter((r) => r.has_old_vector).map((r) => r.id),
  );
  await env.DB.prepare(
    `UPDATE skills
     SET has_embedding = CASE needs_embedding WHEN 1 THEN 0
           ELSE has_embedding END,
         embedding_mode = CASE needs_embedding WHEN 1 THEN NULL
           ELSE embedding_mode END,
         needs_embedding = 0, needs_tagging = 0
     WHERE id IN (SELECT value FROM json_each(?1))`,
  )
    .bind(JSON.stringify(results.map((r) => r.id)))
    .run();
  return results.length;
}

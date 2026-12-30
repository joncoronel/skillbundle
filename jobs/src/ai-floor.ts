import {
  EMBED_MIN_INSTALLS,
  MATCH_MIN_INSTALLS,
  TAG_MIN_INSTALLS,
} from "../../shared/aiFloor";
import type { Env } from "./env";
import { deleteVectors } from "./vectors";

/** Why there are floors, and who is exempt: shared/aiFloor.ts. */
const meets = (floor: number) =>
  `(installs >= ${floor} OR is_github_only = 1 OR curated_owner IS NOT NULL)`;

/** Whether repo matching may return it, and so where its vector goes (vectors.ts). */
export const IS_MATCHABLE = meets(MATCH_MIN_INSTALLS);

const MEETS_FLOOR = {
  needs_embedding: meets(EMBED_MIN_INSTALLS),
  needs_tagging: meets(TAG_MIN_INSTALLS),
};
/** In the queue for one, but too small for it. */
const NO_VECTOR = `(needs_embedding = 1 AND NOT ${MEETS_FLOOR.needs_embedding})`;
const NO_TAGS = `(needs_tagging = 1 AND NOT ${MEETS_FLOOR.needs_tagging})`;

const DROP_BATCH = 500;

/** Skills waiting for a vector or for categories, in random order (steps.ts). */
export async function listWaiting(
  env: Env,
  flag: keyof typeof MEETS_FLOOR,
): Promise<number[]> {
  const { results } = await env.DB.prepare(
    `SELECT id FROM skills
     WHERE ${flag} = 1 AND is_delisted = 0 AND ${MEETS_FLOOR[flag]}
     ORDER BY random()`,
  ).all<{ id: number }>();
  return results.map((r) => r.id);
}

/**
 * Takes skills under a floor out of its queue. Tags stay, since they cost
 * nothing. A vector goes: it describes the file before this change. Call it until
 * it returns 0.
 */
export async function dropBelowFloor(env: Env): Promise<number> {
  const { results } = await env.DB.prepare(
    `SELECT id, ${NO_VECTOR} AND has_embedding = 1 AS has_old_vector
     FROM skills
     WHERE ${NO_VECTOR} OR ${NO_TAGS}
     LIMIT ${DROP_BATCH}`,
  ).all<{ id: number; has_old_vector: number }>();
  if (results.length === 0) return 0;
  await deleteVectors(
    env,
    results.filter((r) => r.has_old_vector).map((r) => r.id),
  );
  await env.DB.prepare(
    `UPDATE skills
     SET has_embedding = iif(${NO_VECTOR}, 0, has_embedding),
         embedding_mode = iif(${NO_VECTOR}, NULL, embedding_mode),
         needs_embedding = iif(${NO_VECTOR}, 0, needs_embedding),
         needs_tagging = iif(${NO_TAGS}, 0, needs_tagging)
     WHERE id IN (SELECT value FROM json_each(?1))`,
  )
    .bind(JSON.stringify(results.map((r) => r.id)))
    .run();
  return results.length;
}

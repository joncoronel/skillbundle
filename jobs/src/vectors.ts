import type { Env } from "./env";

/** Vectorize refuses more ids than this in one call (error 40007). Its docs don't
 *  say so; tried on staging on Dec 26 2026. */
const MAX_VECTOR_IDS = 100;

/**
 * A skill's vector is in one of two places. Vectorize is what repo matching and similar
 * skills search. A skill too small for that (shared/aiFloor.ts) has its vector in D1,
 * where only its own page reads it, to search Vectorize with.
 */
export type StoredVector = { id: number; values: number[]; matchable: boolean };

export async function saveVectors(
  env: Env,
  vectors: StoredVector[],
): Promise<void> {
  const [large, small] = [true, false].map((is) =>
    vectors.filter((v) => v.matchable === is),
  );
  if (large.length > 0) {
    await env.VECTORS.upsert(
      large.map(({ id, values }) => ({ id: String(id), values })),
    );
    await deleteSmall(env, idsOf(large));
  }
  if (small.length > 0) {
    await env.DB.batch(
      small.map(({ id, values }) =>
        env.DB.prepare(
          `INSERT INTO small_skill_vectors (skill, vector) VALUES (?1, ?2)
           ON CONFLICT (skill) DO UPDATE SET vector = excluded.vector`,
        ).bind(id, new Float32Array(values).buffer),
      ),
    );
    // One that shrank since its last vector still has that one there.
    await deleteLarge(env, idsOf(small));
  }
}

export async function deleteVectors(env: Env, ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await deleteLarge(env, ids);
  await deleteSmall(env, ids);
}

const idsOf = (vectors: StoredVector[]) => vectors.map((v) => v.id);

async function deleteSmall(env: Env, ids: number[]) {
  await env.DB.prepare(
    `DELETE FROM small_skill_vectors
     WHERE skill IN (SELECT value FROM json_each(?1))`,
  )
    .bind(JSON.stringify(ids))
    .run();
}

async function deleteLarge(env: Env, ids: number[]) {
  for (let i = 0; i < ids.length; i += MAX_VECTOR_IDS) {
    await env.VECTORS.deleteByIds(ids.slice(i, i + MAX_VECTOR_IDS).map(String));
  }
}

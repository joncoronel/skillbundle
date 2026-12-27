import type { Env } from "./env";

/** Vectorize refuses more ids than this in one call (error 40007). Its docs don't
 *  say so; tried on staging on Dec 26 2026. */
const MAX_VECTOR_IDS = 100;

export async function deleteVectors(env: Env, ids: number[]): Promise<void> {
  for (let i = 0; i < ids.length; i += MAX_VECTOR_IDS) {
    await env.VECTORS.deleteByIds(ids.slice(i, i + MAX_VECTOR_IDS).map(String));
  }
}

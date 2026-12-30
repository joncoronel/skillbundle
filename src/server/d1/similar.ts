import type { SkillListRow, SkillRef } from "@/lib/catalog-types";
import { LIST_COLUMNS, toListRow, type Raw } from "./catalog";
import type { Database, VectorIndex } from "./database";

/** How many a skill page shows. */
const SHOWN = 4;
/** Read well past that: copies, namesakes and delisted skills are dropped after. */
const NEAREST = 40;
/** Keeps the category walk below short, since it goes down the installs index. */
const CATEGORY_MIN_INSTALLS = 500;

/**
 * Skills that do much the same as this one, best first: the nearest by meaning, or the
 * most installed of its category when it has no vector (shared/aiFloor.ts), or there is
 * no index to ask (local development) or it's down.
 *
 * `isSettled` is false when there may be better ones soon.
 */
export async function getSimilarSkills(
  db: Database,
  vectors: VectorIndex | undefined,
  { source, skillId }: SkillRef,
): Promise<{ similar: SkillListRow[]; isSettled: boolean }> {
  const self = await db
    .prepare(
      `SELECT id, content_hash AS hash, has_embedding AS hasEmbedding,
              primary_category AS category,
              needs_embedding + needs_tagging > 0 AS isWaiting
       FROM skills WHERE source = ?1 AND skill_id = ?2`,
    )
    .bind(source, skillId)
    .first<{
      id: number;
      hash: string | null;
      hasEmbedding: number;
      category: string | null;
      isWaiting: number;
    }>();
  if (!self) return { similar: [], isSettled: true };

  const isOther = `s.id <> ?2 AND s.skill_id <> ?3 AND s.content_hash IS NOT ?4
    AND is_delisted = 0 AND is_duplicate = 0`;
  // Has a vector, but the index didn't give it: it's down, or it is still adding a new
  // one, which takes a minute or two.
  let isMissing = false;
  if (vectors && self.hasEmbedding === 1) {
    const matches = await nearest(db, vectors, self.id).catch((e: unknown) => {
      console.error("Vectorize gave no similar skills", e);
      return null;
    });
    isMissing = !matches;
    if (matches) {
      const { results } = await db
        .prepare(
          `SELECT ${LIST_COLUMNS}
           FROM json_each(?1) j CROSS JOIN skills s ON s.id = j.value
           WHERE ${isOther} ORDER BY j.key`,
        )
        .bind(
          JSON.stringify(matches.map((m) => Number(m.id))),
          self.id,
          skillId,
          self.hash,
        )
        .all<Raw<SkillListRow>>();
      if (results.length > 0)
        return {
          similar: onePerName(results.map(toListRow)),
          isSettled: true,
        };
    }
  }

  if (!self.category)
    return { similar: [], isSettled: !isMissing && self.isWaiting === 0 };
  const { results } = await db
    .prepare(
      `SELECT ${LIST_COLUMNS} FROM skills s
       WHERE primary_category = ?1 AND installs >= ${CATEGORY_MIN_INSTALLS}
         AND ${isOther}
       ORDER BY installs DESC LIMIT ${SHOWN * 3}`,
    )
    .bind(self.category, self.id, skillId, self.hash)
    .all<Raw<SkillListRow>>();
  return {
    similar: onePerName(results.map(toListRow)),
    isSettled: !isMissing,
  };
}

async function nearest(db: Database, vectors: VectorIndex, id: number) {
  const own = await ownVector(db, vectors, id);
  if (!own) return null;
  const { matches } = await vectors.query(own, { topK: NEAREST });
  return matches;
}

/** From one of the two places it can be in (jobs/src/vectors.ts). */
async function ownVector(db: Database, vectors: VectorIndex, id: number) {
  const small = await db
    .prepare(`SELECT vector FROM small_skill_vectors WHERE skill = ?1`)
    .bind(id)
    // D1 gives a BLOB back as a list of bytes.
    .first<{ vector: number[] }>();
  if (small) {
    return Array.from(new Float32Array(new Uint8Array(small.vector).buffer));
  }
  const [large] = await vectors.getByIds([String(id)]);
  return large && Array.from(large.values);
}

/** The same skill is often published by several people. One of each is enough. */
function onePerName(rows: SkillListRow[]): SkillListRow[] {
  const seen = new Set<string>();
  return rows
    .filter((row) => !seen.has(row.skillId) && seen.add(row.skillId))
    .slice(0, SHOWN);
}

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
 * most installed of its category when it has no vector (shared/aiFloor.ts) or there is
 * no index to ask (local development).
 */
export async function getSimilarSkills(
  db: Database,
  vectors: VectorIndex | undefined,
  { source, skillId }: SkillRef,
): Promise<SkillListRow[]> {
  const self = await db
    .prepare(
      `SELECT id, content_hash AS hash, has_embedding AS hasEmbedding,
              primary_category AS category
       FROM skills WHERE source = ?1 AND skill_id = ?2`,
    )
    .bind(source, skillId)
    .first<{
      id: number;
      hash: string | null;
      hasEmbedding: number;
      category: string | null;
    }>();
  if (!self) return [];

  const isOther = `s.id <> ?2 AND s.skill_id <> ?3 AND s.content_hash IS NOT ?4
    AND is_delisted = 0 AND is_duplicate = 0`;
  if (vectors && self.hasEmbedding === 1) {
    const [own] = await vectors.getByIds([String(self.id)]);
    if (own) {
      const { matches } = await vectors.query(Array.from(own.values), {
        topK: NEAREST,
      });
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
      if (results.length > 0) return onePerName(results.map(toListRow));
    }
  }

  if (!self.category) return [];
  const { results } = await db
    .prepare(
      `SELECT ${LIST_COLUMNS} FROM skills s
       WHERE primary_category = ?1 AND installs >= ${CATEGORY_MIN_INSTALLS}
         AND ${isOther}
       ORDER BY installs DESC LIMIT ${SHOWN * 3}`,
    )
    .bind(self.category, self.id, skillId, self.hash)
    .all<Raw<SkillListRow>>();
  return onePerName(results.map(toListRow));
}

/** The same skill is often published by several people. One of each is enough. */
function onePerName(rows: SkillListRow[]): SkillListRow[] {
  const seen = new Set<string>();
  return rows
    .filter((row) => !seen.has(row.skillId) && seen.add(row.skillId))
    .slice(0, SHOWN);
}

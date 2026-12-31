import { CATEGORIES_VERSION, deriveTags } from "../../shared/categories";
import {
  categorizeSkill,
  SKILL_CONTENT_CHARS,
  TaggingInputRejectedError,
  type SkillCategorization,
} from "../../shared/categorize";
import type { Env } from "./env";
import { queuePages } from "./queue-pages";
import { eachOf } from "./steps";

export const TAGS_PER_STEP = 25;
/** A Worker opens six connections at once. */
const CONCURRENCY = 6;
/** Too few to tell an outage from skills that always fail. */
const OUTAGE_MIN = 5;

export type TagResult = {
  tagged: number;
  /** Refused by the model. They keep the tags they had. */
  refused: number;
  /** No answer. Still waiting. */
  failed: number;
};

type Row = {
  id: number;
  source: string;
  skill_id: string;
  name: string;
  description: string | null;
  body: string | null;
  tags: string | null;
  content_updated_at: number | null;
};

/** Has the model pick each skill's categories. */
export async function tagSkills(
  env: Env,
  ids: number[],
  /** Another one in tests. */
  categorize = categorizeSkill,
): Promise<TagResult> {
  const { results: rows } = await env.DB.prepare(
    `SELECT s.id, s.source, s.skill_id, s.name, s.description, s.tags,
            s.content_updated_at, substr(c.body, 1, ?2) AS body
     FROM json_each(?1) j
     CROSS JOIN skills s ON s.id = j.value
     LEFT JOIN skill_content c ON c.skill = s.id
     WHERE s.needs_tagging = 1 AND s.is_delisted = 0`,
  )
    .bind(JSON.stringify(ids), SKILL_CONTENT_CHARS)
    .all<Row>();

  const tagged: { row: Row; result: SkillCategorization; tags: string }[] = [];
  const refused: Row[] = [];
  let failed = 0;
  let failure: unknown;
  await eachOf(rows, CONCURRENCY, async (row) => {
    try {
      const result = await categorize({
        name: row.name,
        description: row.description ?? undefined,
        content: row.body ?? undefined,
      });
      const tags = deriveTags(
        result.scores,
        result.primary,
        result.primaryConfidence,
      );
      tagged.push({ row, result, tags: JSON.stringify(tags) });
    } catch (e) {
      if (e instanceof TaggingInputRejectedError) {
        refused.push(row);
      } else {
        failed++;
        failure = e;
      }
    }
  });
  if (failure) console.error(`Tagging failed for ${failed} skills`, failure);
  // Before anything is saved: all of them refused means our questions are, and that must
  // not empty the queue.
  if (tagged.length === 0 && rows.length >= OUTAGE_MIN) {
    throw new Error(
      `The categories model answered for none of ${rows.length} skills`,
    );
  }

  const now = Date.now();
  // One whose file changed meanwhile stays queued, for its new text.
  const stillWaiting =
    "needs_tagging = content_updated_at IS NOT j.value ->> 'updated'";
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE skills
       SET ${stillWaiting},
           tags = j.value ->> 'tags',
           tag_scores = j.value ->> 'scores',
           primary_category = j.value ->> 'primary',
           primary_category_confidence = j.value ->> 'confidence',
           tags_model = j.value ->> 'model',
           tags_version = ?2, tagged_at = ?3, tag_skip_reason = NULL
       FROM json_each(?1) j
       WHERE skills.id = j.value ->> 'id' AND is_delisted = 0`,
    ).bind(
      JSON.stringify(
        tagged.map(({ row, result, tags }) => ({
          id: row.id,
          updated: row.content_updated_at,
          tags,
          scores: JSON.stringify(result.scores),
          primary: result.primary ?? null,
          confidence: result.primaryConfidence,
          model: result.model,
        })),
      ),
      CATEGORIES_VERSION,
      now,
    ),
    env.DB.prepare(
      `UPDATE skills
       SET ${stillWaiting}, tag_skip_reason = 'input_rejected'
       FROM json_each(?1) j WHERE skills.id = j.value ->> 'id'`,
    ).bind(
      JSON.stringify(
        refused.map((r) => ({ id: r.id, updated: r.content_updated_at })),
      ),
    ),
    // The page lists the categories.
    queuePages(
      env.DB,
      tagged.filter((t) => t.tags !== t.row.tags).map((t) => t.row),
      now,
    ),
  ]);
  return { tagged: tagged.length, refused: refused.length, failed };
}

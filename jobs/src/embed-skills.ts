import {
  EmbeddingInputTooLongError,
  embedTexts,
  truncateForEmbedding,
} from "../../convex/lib/embeddings";
import type { Env } from "./env";
import { deleteVectors } from "./vectors";

export const EMBEDDINGS_PER_STEP = 50;

export type EmbedResult = {
  embedded: number;
  /** Refused as too long, even without the body. */
  refused: number;
};

type Row = {
  id: number;
  name: string;
  description: string | null;
  body: string | null;
  content_updated_at: number | null;
};
type Vector = { row: Row; values: number[]; mode: "full" | "minimal" };

const textOf = (row: Row, withBody: boolean) =>
  truncateForEmbedding(
    [row.name, row.description, withBody && row.body]
      .filter(Boolean)
      .join("\n\n"),
  );

/** Makes the vectors that repo matching searches. The port of Convex's
 *  `embedSkillsBatch`. */
export async function embedSkills(
  env: Env,
  ids: number[],
): Promise<EmbedResult> {
  const { results: rows } = await env.DB.prepare(
    `SELECT s.id, s.name, s.description, s.content_updated_at,
            substr(c.body, 1, 16000) AS body
     FROM json_each(?1) j
     CROSS JOIN skills s ON s.id = j.value
     LEFT JOIN skill_content c ON c.skill = s.id
     WHERE s.needs_embedding = 1 AND s.is_delisted = 0`,
  )
    .bind(JSON.stringify(ids))
    .all<Row>();
  if (rows.length === 0) return { embedded: 0, refused: 0 };

  let vectors: Vector[];
  try {
    const all = await embedTexts(
      rows.map((r) => textOf(r, true)),
      "document",
    );
    vectors = rows.map((row, i) => ({ row, values: all[i]!, mode: "full" }));
  } catch (e) {
    if (!(e instanceof EmbeddingInputTooLongError)) throw e;
    // One refused text refuses them all.
    vectors = [];
    for (const row of rows) {
      const vector =
        (await embedOne(row, "full")) ?? (await embedOne(row, "minimal"));
      if (vector) vectors.push(vector);
    }
  }
  const done = new Set(vectors.map((v) => v.row.id));
  const refused = rows.filter((r) => !done.has(r.id));

  // Vectors first: if the database write then fails, the skills stay queued.
  if (vectors.length > 0) {
    await env.VECTORS.upsert(
      vectors.map(({ row, values }) => ({ id: String(row.id), values })),
    );
  }
  await deleteVectors(
    env,
    refused.map((r) => r.id),
  );
  // One whose file changed meanwhile stays queued, for its new text.
  const write = (sql: string, list: object[]) =>
    env.DB.prepare(
      `UPDATE skills
       SET needs_embedding = content_updated_at IS NOT j.value ->> 'updated',
           ${sql}
       FROM json_each(?1) j
       WHERE skills.id = j.value ->> 'id' AND is_delisted = 0`,
    ).bind(JSON.stringify(list));
  await env.DB.batch([
    write(
      `has_embedding = 1, embedding_mode = j.value ->> 'mode',
       embedding_skip_reason = NULL`,
      vectors.map(({ row, mode }) => ({
        id: row.id,
        updated: row.content_updated_at,
        mode,
      })),
    ),
    write(
      `has_embedding = 0, embedding_mode = NULL,
       embedding_skip_reason = 'input_too_long'`,
      refused.map((r) => ({ id: r.id, updated: r.content_updated_at })),
    ),
  ]);
  return { embedded: vectors.length, refused: refused.length };
}

async function embedOne(
  row: Row,
  mode: "full" | "minimal",
): Promise<Vector | null> {
  try {
    const [values] = await embedTexts(
      [textOf(row, mode === "full")],
      "document",
    );
    return { row, values: values!, mode };
  } catch (e) {
    if (e instanceof EmbeddingInputTooLongError) return null;
    throw e;
  }
}

import {
  EmbeddingInputTooLongError,
  embedTexts,
  MAX_INPUT_CHARS,
} from "../../shared/embeddings";
import type { Env } from "./env";
import { IS_MATCHABLE } from "./ai-floor";
import { deleteVectors, saveVectors } from "./vectors";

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
  matchable: number;
};
type Mode = "full" | "minimal";

/** `embedTexts` cuts it to MAX_INPUT_CHARS. */
const textOf = (row: Row, mode: Mode) =>
  [row.name, row.description, mode === "full" && row.body]
    .filter(Boolean)
    .join("\n\n");

/** Makes the vectors for repo matching and similar skills. */
export async function embedSkills(
  env: Env,
  ids: number[],
): Promise<EmbedResult> {
  const { results: rows } = await env.DB.prepare(
    `SELECT s.id, s.name, s.description, s.content_updated_at,
            substr(c.body, 1, ?2) AS body, ${IS_MATCHABLE} AS matchable
     FROM json_each(?1) j
     CROSS JOIN skills s ON s.id = j.value
     LEFT JOIN skill_content c ON c.skill = s.id
     WHERE s.needs_embedding = 1 AND s.is_delisted = 0`,
  )
    .bind(JSON.stringify(ids), MAX_INPUT_CHARS)
    .all<Row>();
  if (rows.length === 0) return { embedded: 0, refused: 0 };

  const todo = rows.map((row) => ({ row, mode: "full" as Mode }));
  const refused: Row[] = [];
  let values: number[][] = [];
  while (todo.length > 0) {
    try {
      values = await embedTexts(
        todo.map(({ row, mode }) => textOf(row, mode)),
        "document",
      );
      break;
    } catch (e) {
      const bad = e instanceof EmbeddingInputTooLongError && todo[e.badIndex];
      if (!bad) throw e;
      // One text that is too long refuses them all. Try it without the body, and
      // then the others without it.
      if (bad.mode === "full") {
        bad.mode = "minimal";
      } else {
        refused.push(bad.row);
        todo.splice(todo.indexOf(bad), 1);
      }
    }
  }
  const vectors = todo.map((t, i) => ({ ...t, values: values[i]! }));

  // Vectors first: if the database write then fails, the skills stay queued.
  await saveVectors(
    env,
    vectors.map(({ row, values }) => ({
      id: row.id,
      values,
      matchable: row.matchable === 1,
    })),
  );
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

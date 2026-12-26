import { createReadStream } from "node:fs";
import { join } from "node:path";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Doc = Record<string, any>;

/**
 * One table of an unzipped `npx convex export`, row by row.
 *
 * Splits on "\n" alone. Node's readline also ends a line at U+2028 and U+2029,
 * which JSON allows inside a string, so a SKILL.md holding one was cut in half.
 *
 * An export has a file for every table, empty ones too. A missing one means the
 * wrong folder, or an export made without `--include-file-storage`, so it throws.
 */
export async function* readTable(
  folder: string,
  table: string,
): AsyncGenerator<Doc> {
  let rest = "";
  const file = createReadStream(join(folder, table, "documents.jsonl"), "utf8");
  for await (const chunk of file) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop()!;
    for (const line of lines) if (line) yield JSON.parse(line);
  }
  if (rest) yield JSON.parse(rest);
}

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { versionFileKey } from "../../convex/lib/versionFiles";
import {
  COLUMNS,
  type FileRow,
  type Manifest,
  type Table,
  type VectorRow,
} from "../import/format";
import type { Env } from "./env";

/**
 * Loads the tables and vectors that `jobs/import/convert.ts` made from a Convex
 * export; ImportFiles below does the files. The parts wait in R2 under
 * `import/`. One step per part, and loading a part twice changes
 * nothing, so a failure picks up where it stopped.
 *
 * DELETE once production runs on D1. Plan 012, step 7 lists what goes with it.
 */
export class ImportData extends WorkflowEntrypoint<Env> {
  async run(_event: WorkflowEvent<unknown>, step: WorkflowStep) {
    const manifest = await step.do("start", () => start(this.env));
    const kinds = [...(Object.keys(COLUMNS) as Table[]), "vectors"] as const;
    for (const kind of kinds) {
      for (const part of manifest.parts.filter((p) => p.kind === kind)) {
        await step.do(part.key, () => loadPart(this.env, part.key, kind));
      }
    }
    return await step.do("check", () => check(this.env, manifest));
  }
}

/** Files fetched in one step, which is also what a failure repeats. */
const FILES_PER_STEP = 250;

/**
 * Copies the raw SKILL.md files from Convex's storage to R2. A run opens at most
 * six connections, so 185,000 files need several at once: start one instance per
 * shard, with the parameters `{"shard": 0, "of": 8}` up to `{"shard": 7, "of": 8}`.
 */
export class ImportFiles extends WorkflowEntrypoint<
  Env,
  { shard: number; of: number }
> {
  async run(
    event: WorkflowEvent<{ shard: number; of: number } | string>,
    step: WorkflowStep,
  ) {
    // `cf workflows instances create --params` delivers them as text.
    const { shard, of } =
      typeof event.payload === "string"
        ? (JSON.parse(event.payload) as { shard: number; of: number })
        : event.payload;
    if (!(shard >= 0 && shard < of)) {
      throw new NonRetryableError(`Not a shard: ${shard} of ${of}`);
    }
    const { convexUrl, parts } = await step.do("start", async () =>
      (await readPart(this.env, "manifest.json")).json<Manifest>(),
    );
    const mine = parts
      .filter((p) => p.kind === "files")
      .filter((_, i) => i % of === shard);
    let stored = 0;
    const missing: string[] = [];
    for (const { key, rows } of mine) {
      for (let from = 0; from < rows; from += FILES_PER_STEP) {
        const result = await step.do(`${key} from ${from}`, () =>
          copyFiles(this.env, convexUrl, key, from),
        );
        stored += result.stored;
        missing.push(...result.missing);
      }
    }
    return { stored, missing };
  }
}

async function copyFiles(
  env: Env,
  convexUrl: string,
  key: string,
  from: number,
): Promise<{ stored: number; missing: string[] }> {
  const files = await (await readPart(env, key)).json<FileRow[]>();
  const missing: string[] = [];
  const batch = files.slice(from, from + FILES_PER_STEP);
  await Promise.all(
    batch.map(async ({ hash, convexId }) => {
      const response = await fetch(`${convexUrl}/api/storage/${convexId}`);
      if (response.status === 404) {
        await response.body?.cancel();
        missing.push(hash);
        return;
      }
      if (!response.ok) {
        throw new Error(`Convex answered ${response.status} for ${convexId}`);
      }
      // R2 refuses the file if its bytes don't match the hash.
      await env.FILES.put(versionFileKey(hash), await response.arrayBuffer(), {
        sha256: hash,
        httpMetadata: { contentType: "text/markdown; charset=utf-8" },
      });
    }),
  );
  return { stored: batch.length - missing.length, missing };
}

async function readPart(env: Env, key: string): Promise<R2ObjectBody> {
  const object = await env.FILES.get(`import/${key}`);
  if (!object) throw new NonRetryableError(`import/${key} is not in R2`);
  return object;
}

/** Refuses a database or a vector index that already holds something else. */
export async function start(env: Env): Promise<Manifest> {
  const manifest = await (
    await readPart(env, "manifest.json")
  ).json<Manifest>();
  const [state, skills] = await env.DB.batch([
    env.DB.prepare("SELECT value FROM app_state WHERE key = 'import'"),
    env.DB.prepare("SELECT 1 FROM skills LIMIT 1"),
  ]);
  const [loadedFrom] = state.results as { value: string }[];
  if (loadedFrom ? loadedFrom.value !== manifest.id : skills.results.length) {
    throw new NonRetryableError(
      "This database already has data that isn't from this import. Load into an empty one.",
    );
  }
  // Ids start at 1 in every import, so a vector left from another one would end
  // up belonging to the wrong skill.
  if (!loadedFrom && (await env.VECTORS.describe()).vectorCount > 0) {
    throw new NonRetryableError(
      "The vector index isn't empty. Delete it and create it again first.",
    );
  }
  await env.DB.prepare(
    `INSERT INTO app_state (key, value, updated_at) VALUES ('import', ?1, ?2)
     ON CONFLICT (key) DO NOTHING`,
  )
    .bind(manifest.id, Date.now())
    .run();
  return manifest;
}

export async function loadPart(
  env: Env,
  key: string,
  kind: Table | "vectors",
): Promise<void> {
  if (kind === "vectors") {
    const vectors = await (await readPart(env, key)).json<VectorRow[]>();
    await env.VECTORS.upsert(vectors);
    return;
  }
  // Passed on as text: a part is sized to be one bound value.
  const rows = await (await readPart(env, key)).text();
  const columns: readonly string[] = COLUMNS[kind];
  await env.DB.prepare(
    `INSERT INTO ${kind} (${columns.join(", ")})
     SELECT ${columns.map((c) => `value ->> '${c}'`).join(", ")}
     FROM json_each(?1) WHERE true
     ON CONFLICT DO NOTHING`,
  )
    .bind(rows)
    .run();
}

/** Every table has to end up with exactly the rows the converter counted. */
export async function check(env: Env, manifest: Manifest) {
  const tables = Object.keys(COLUMNS) as Table[];
  const counts = await env.DB.batch<{ n: number }>(
    tables.map((t) => env.DB.prepare(`SELECT count(*) AS n FROM ${t}`)),
  );
  const loaded = Object.fromEntries(
    tables.map((t, i) => [t, counts[i].results[0].n]),
  );
  const wrong = tables.filter((t) => loaded[t] !== (manifest.totals[t] ?? 0));
  if (wrong.length > 0) {
    throw new NonRetryableError(
      `Rows missing: ${wrong.map((t) => `${t} has ${loaded[t]} of ${manifest.totals[t] ?? 0}`).join(", ")}`,
    );
  }
  return loaded;
}

import { introspectWorkflowInstance } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, expect, inject, test, vi } from "vitest";
import { check, loadPart, start } from "../src/import-data";
import type { Env } from "../src/env";
import type { VectorRow } from "../import/format";

// tests/import-fixture.ts writes a small Convex export and converts it with the
// real converter, which needs Node. These are the files it made.
const parts = inject("importParts");
const text = (key: string) => parts[key]!;

beforeEach(async () => {
  for (const key of Object.keys(parts)) {
    await env.FILES.put(`import/${key}`, text(key));
  }
});

async function load(id: string) {
  await using instance = await introspectWorkflowInstance(env.IMPORT_DATA, id);
  await instance.modify((m) => m.disableRetryDelays());
  // Vectorize has no local version; its part is tested on its own below.
  await instance.modify((m) =>
    m.mockStepResult({ name: "vectors-00000.json" }, {}),
  );
  await env.IMPORT_DATA.create({ id });
  await instance.waitForStatus("complete");
  return await instance.getOutput();
}
const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;

test("loads every table, with skills in the order they were created", async () => {
  expect(await load("a")).toMatchObject({
    skills: 3,
    skill_content: 2,
    install_history: 4,
    skill_versions: 2,
    skill_audits: 1,
    held_sources: 1,
  });
  expect(await all("SELECT id, skill_id FROM skills ORDER BY id")).toEqual([
    { id: 1, skill_id: "oldest" },
    { id: 2, skill_id: "newer" },
    { id: 3, skill_id: "orphan" },
  ]);
});

test("the summary wins where the two Convex rows disagree", async () => {
  await load("a");
  expect(
    await env.DB.prepare("SELECT * FROM skills WHERE id = 1").first(),
  ).toMatchObject({
    installs: 120,
    install_rank: 7,
    created_at: 1000,
    origin: "all-time",
    is_delisted: 0,
    has_embedding: 1,
    needs_tagging: 1,
    tags: '["testing"]',
    primary_category_confidence: 0.75,
    description: null,
  });
  // No summary at all: copied from the skill row, not dropped.
  expect(
    await env.DB.prepare("SELECT * FROM skills WHERE id = 3").first(),
  ).toMatchObject({ installs: 5, is_delisted: 1, is_public_add: 1 });
});

test("history keeps only the days a count changed", async () => {
  await load("a");
  expect(
    await all("SELECT * FROM install_history ORDER BY skill, day"),
  ).toEqual([
    { skill: 1, day: "2026-12-01", installs: 100 },
    { skill: 1, day: "2026-12-04", installs: 110 },
    { skill: 1, day: "2026-12-05", installs: 100 },
    { skill: 2, day: "2026-12-05", installs: 1 },
  ]);
});

test("a file shared by two versions is stored once, under its hash", async () => {
  await load("a");
  const versions = await all("SELECT file_hash FROM skill_versions");
  expect(new Set(versions.map((v) => v.file_hash)).size).toBe(1);
  const { objects } = await env.FILES.list({ prefix: "versions/" });
  expect(objects.map((o) => o.key)).toEqual([
    `versions/${versions[0]!.file_hash}`,
  ]);
  const file = await env.FILES.get(objects[0]!.key);
  expect(await file!.text()).toBe("---\nname: é\n---\nBody ✓\n");
});

test("running the same import again changes nothing", async () => {
  await load("a");
  const before = await all("SELECT * FROM skills");
  expect(await load("b")).toMatchObject({ skills: 3 });
  expect(await all("SELECT * FROM skills")).toEqual(before);
});

test("refuses a database that holds other data", async () => {
  await env.DB.prepare(
    `INSERT INTO skills (source, skill_id, name, origin, created_at, last_seen_at)
     VALUES ('a/b', 'c', 'c', 'all-time', 0, 0)`,
  ).run();
  await expect(start(env as unknown as Env)).rejects.toThrow(
    "already has data",
  );
  expect(await all("SELECT count(*) AS n FROM skills")).toEqual([{ n: 1 }]);
});

test("says which table came up short", async () => {
  await load("a");
  await env.DB.prepare("DELETE FROM skill_audits").run();
  const manifest = JSON.parse(text("manifest.json"));
  await expect(check(env as unknown as Env, manifest)).rejects.toThrow(
    "skill_audits has 0 of 1",
  );
});

test("vectors go in under the skill's new id, without delisted ones", async () => {
  const upsert = vi.fn();
  await loadPart({ ...env, VECTORS: { upsert } } as unknown as Env, {
    key: "vectors-00000.json",
    kind: "vectors",
  });
  const [vectors] = upsert.mock.calls[0] as [VectorRow[]];
  expect(vectors).toEqual([{ id: "1", values: [0.5, -0.5] }]);
});

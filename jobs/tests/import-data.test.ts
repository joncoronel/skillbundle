import { introspectWorkflowInstance } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, inject, test, vi } from "vitest";
import { check, loadPart, start } from "../src/import-data";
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
  await env.IMPORT_DATA.create({ id });
  await instance.waitForStatus("complete");
  return await instance.getOutput();
}
const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;

test("loads every table, with skills in the order they were created", async () => {
  expect(await load("a")).toMatchObject({
    skills: 3,
    skill_content: 2,
    install_history: 5,
    skill_versions: 2,
    skill_audits: 1,
    held_sources: 3,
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
    // Cleared on the summary, still on the old skill row.
    description: null,
    curated_owner: null,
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
    // The skill says 120 and its last recorded day says 100, so the day it was
    // last seen gets the current count.
    { skill: 1, day: "2026-12-07", installs: 120 },
    { skill: 2, day: "2026-12-05", installs: 1 },
  ]);
  // Where each chart ends: the last day with a count, changed or not.
  expect(await all("SELECT id, counted_day FROM skills ORDER BY id")).toEqual([
    { id: 1, counted_day: "2026-12-07" },
    { id: 2, counted_day: "2026-12-05" },
    { id: 3, counted_day: null },
  ]);
});

async function copyFiles(answer: () => Response) {
  const fetched = vi.fn<(url: string) => Promise<Response>>(async () =>
    answer(),
  );
  vi.stubGlobal("fetch", fetched);
  await using instance = await introspectWorkflowInstance(
    env.IMPORT_FILES,
    "files",
  );
  await instance.modify((m) => m.disableRetryDelays());
  // As text, the way the CLI sends it.
  await env.IMPORT_FILES.create({
    id: "files",
    params: JSON.stringify({ shard: 0, of: 1 }),
  });
  await instance.waitForStatus("complete");
  return {
    output: await instance.getOutput(),
    urls: fetched.mock.calls.map(([url]) => url),
  };
}
afterEach(() => vi.unstubAllGlobals());

test("a file shared by two versions is fetched and stored once, under its hash", async () => {
  await load("a");
  const { output, urls } = await copyFiles(
    () => new Response(inject("skillFile")),
  );
  expect(output).toEqual({ stored: 1, missing: [] });
  expect(urls).toEqual(["https://example.convex.cloud/api/storage/uuid-f1"]);

  const versions = await all("SELECT DISTINCT file_hash FROM skill_versions");
  expect(versions).toHaveLength(1);
  const file = await env.FILES.get(`versions/${versions[0]!.file_hash}`);
  expect(await file!.text()).toBe(inject("skillFile"));
});

test("a file that is gone from Convex is reported, not fatal", async () => {
  const { output } = await copyFiles(() => new Response(null, { status: 404 }));
  expect(output).toMatchObject({ stored: 0, missing: [expect.any(String)] });
});

test("a failed fetch is tried again", async () => {
  let failures = 2;
  const { output, urls } = await copyFiles(() =>
    failures-- > 0
      ? new Response("busy", { status: 503 })
      : new Response(inject("skillFile")),
  );
  expect(output).toEqual({ stored: 1, missing: [] });
  expect(urls).toHaveLength(3);
});

test("a hold keeps its status and its batch", async () => {
  await load("a");
  const holds = await all(
    `SELECT source, status, account_created, account_gone, same_day_batch
     FROM held_sources ORDER BY held_at`,
  );
  const plain = { account_created: null, account_gone: 0, same_day_batch: 0 };
  expect(holds).toEqual([
    { source: "new/one", status: "held", ...plain },
    { source: "new/small", status: "unchecked", ...plain },
    {
      source: "new/batch",
      status: "held",
      account_created: "2026-03-11",
      account_gone: 0,
      same_day_batch: 1,
    },
  ]);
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
  await expect(start(env)).rejects.toThrow("already has data");
  expect(await all("SELECT count(*) AS n FROM skills")).toEqual([{ n: 1 }]);
});

test("says which table came up short", async () => {
  await load("a");
  await env.DB.prepare("DELETE FROM skill_audits").run();
  const manifest = JSON.parse(text("manifest.json"));
  await expect(check(env, manifest)).rejects.toThrow("skill_audits has 0 of 1");
});

test("vectors go in under the skill's new id, without delisted ones", async () => {
  await load("a");
  const stored = await env.FILES.get("test/vectors");
  expect(await stored!.json<VectorRow[]>()).toEqual([
    { id: "1", values: [0.5, -0.5] },
  ]);
});

test("refuses a vector index left from another import", async () => {
  await env.VECTORS.upsert([{ id: "9", values: [1, 1] }]);
  await expect(start(env)).rejects.toThrow("vector index isn't empty");
  // Nothing was stamped, so it works once the index is empty.
  await env.FILES.delete("test/vectors");
  expect(await load("a")).toMatchObject({ skills: 3 });
});

test("a part that didn't upload stops the load, even beside an older one", async () => {
  const manifest = JSON.parse(text("manifest.json"));
  const { key } = manifest.parts.find(
    (p: { kind: string }) => p.kind === "skills",
  );
  await env.FILES.put("import/older-skills-00000.json", text(key));
  await env.FILES.delete(`import/${key}`);
  await expect(loadPart(env, key, "skills")).rejects.toThrow("is not in R2");
});

test("text holding a line separator survives the copy", async () => {
  await load("a");
  expect(await all("SELECT body FROM skill_content WHERE skill = 1")).toEqual([
    { body: "Old\u2028text\u2029here" },
  ]);
});

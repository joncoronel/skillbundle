import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import type { VectorIndex } from "../../src/server/d1/database";
import { getSimilarSkills } from "../../src/server/d1/similar";

let nextId = 1;
async function addSkill(name: string, row: Record<string, unknown> = {}) {
  const at = name.lastIndexOf("/");
  const id = nextId++;
  const all: Record<string, unknown> = {
    id,
    source: name.slice(0, at),
    skill_id: name.slice(at + 1),
    name: name.slice(at + 1),
    created_at: 1000,
    origin: "all-time",
    last_seen_at: 1000,
    content_hash: `hash-${id}`,
    ...row,
  };
  const columns = Object.keys(all);
  await env.DB.prepare(
    `INSERT INTO skills (${columns.join(", ")})
     VALUES (${columns.map(() => "?").join(", ")})`,
  )
    .bind(...Object.values(all))
    .run();
  return id;
}
/** An index that answers with these ids, nearest first. */
const index = (ids: number[]): VectorIndex => ({
  getByIds: async ([id]) => [{ id, values: [1, 0] }],
  query: async () => ({ matches: ids.map((id) => ({ id: String(id) })) }),
});
const names = async (vectors: VectorIndex | undefined, name: string) => {
  const at = name.lastIndexOf("/");
  const ref = { source: name.slice(0, at), skillId: name.slice(at + 1) };
  return (await getSimilarSkills(env.DB, vectors, ref)).map(
    (s) => `${s.source}/${s.skillId}`,
  );
};

test("the nearest by meaning, without itself, its copies or gone ones", async () => {
  const self = await addSkill("a/b/me", { has_embedding: 1 });
  const far = await addSkill("a/b/far", { installs: 9000 });
  const near = await addSkill("c/d/near");
  const copy = await addSkill("c/d/copy", { content_hash: `hash-${self}` });
  const namesake = await addSkill("e/f/me");
  const gone = await addSkill("c/d/gone", { is_delisted: 1 });
  const nearAgain = await addSkill("g/h/near");
  expect(
    await names(
      index([self, copy, namesake, gone, near, nearAgain, far]),
      "a/b/me",
    ),
  ).toEqual(["c/d/near", "a/b/far"]);
});

test("its category's most installed when it has no vector", async () => {
  await addSkill("x/y/me", { primary_category: "testing" });
  await addSkill("x/y/big", { primary_category: "testing", installs: 900 });
  await addSkill("x/y/bigger", { primary_category: "testing", installs: 901 });
  await addSkill("x/y/small", { primary_category: "testing", installs: 499 });
  await addSkill("x/y/other", { primary_category: "docs", installs: 900 });
  expect(await names(index([]), "x/y/me")).toEqual(["x/y/bigger", "x/y/big"]);
  expect(await names(undefined, "x/y/me")).toEqual(["x/y/bigger", "x/y/big"]);
  await addSkill("x/y/untagged");
  expect(await names(undefined, "x/y/untagged")).toEqual([]);
  expect(await names(undefined, "x/y/unknown")).toEqual([]);
});

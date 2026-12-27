import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestProject } from "vitest/node";
import { convert } from "../import/convert.ts";

declare module "vitest" {
  interface ProvidedContext {
    importParts: Record<string, string>;
    skillFile: string;
  }
}

const FILE = "---\nname: é\n---\nBody ✓\n";

const skill = (id: string, at: number, more: object) => ({
  _id: id,
  _creationTime: at,
  source: "owner/repo",
  skillId: id,
  name: id,
  leaderboard: "all-time",
  lastSynced: 0,
  // Dec 8, 06:00 UTC, which is still Dec 7 in Los Angeles.
  lastSeenInApi: Date.parse("2026-12-08T06:00:00Z") + 0.5,
  isDelisted: false,
  ...more,
});
const count = (skillDocId: string, day: string, installs: number) => ({
  skillDocId,
  day,
  installs,
});
const version = (rawStorageId: string, changedAt: number) => ({
  skillDocId: "oldest",
  changedAt,
  syncHash: `h${changedAt}`,
  rawStorageId,
  rawBytes: 1,
  descriptionChanged: false,
  contentChanged: true,
  isBaseline: false,
});
const stored = (id: string) => ({
  _id: id,
  sha256: createHash("sha256").update(FILE).digest("base64"),
  size: Buffer.byteLength(FILE),
  internalId: `uuid-${id}`,
});

/** What `npx convex export` writes, one list of rows per table. */
const EXPORT: Record<string, object[]> = {
  // Out of creation order, as an export can be.
  skills: [
    skill("newer", 2000.7, { installs: 1, content: "New" }),
    skill("oldest", 1000.2, {
      installs: 90,
      content: "Old\u2028text\u2029here",
      description: "stale",
      curatedOwner: "stale",
      needsTagging: true,
      tags: ["testing"],
      primaryCategoryConfidence: 0.75,
    }),
    skill("orphan", 3000, { installs: 5, isDelisted: true, publicAdd: true }),
  ],
  // Exports have a file for empty tables too.
  curatedOwnerSummaries: [],
  wellKnownIndexes: [],
  repoSweepState: [],
  githubRepoResolution: [],
  skillSummaries: [
    {
      ...skill("oldest", 1500, {}),
      skillDocId: "oldest",
      installs: 120,
      installRank: 7,
      tags: ["testing"],
    },
    { ...skill("newer", 2500, {}), skillDocId: "newer", installs: 1 },
  ],
  skillEmbeddings: [
    { skillId: "oldest", embedding: [0.5, -0.5], isDelisted: false },
    { skillId: "orphan", embedding: [1, 1], isDelisted: true },
  ],
  skillSnapshots: [
    count("oldest", "2026-12-05", 100),
    count("oldest", "2026-12-01", 100),
    count("oldest", "2026-12-02", 100),
    count("oldest", "2026-12-04", 110),
    count("newer", "2026-12-05", 1),
    count("deleted", "2026-12-05", 1),
  ],
  skillVersions: [version("f1", 10), version("f2", 20)],
  _storage: [stored("f1"), stored("f2")],
  skillAudits: [{ skillDocId: "oldest", audits: [{ provider: "x" }] }],
  heldSources: [
    {
      source: "new/one",
      status: "held",
      heldAt: 1,
      skillId: "a",
      installs: 900,
    },
    {
      source: "new/small",
      status: "unchecked",
      heldAt: 2,
      skillId: "a",
      installs: 90,
    },
    {
      source: "new/batch",
      status: "held",
      heldAt: 3,
      skillId: "a",
      installs: 90,
      accountCreated: "2026-03-11",
      sameDayBatch: true,
    },
  ],
};

export default async function setup(project: TestProject) {
  const dir = await mkdtemp(join(tmpdir(), "import-"));
  const from = join(dir, "export");
  for (const [table, rows] of Object.entries(EXPORT)) {
    await mkdir(join(from, table), { recursive: true });
    await writeFile(
      join(from, table, "documents.jsonl"),
      rows.map((r) => JSON.stringify(r) + "\n").join(""),
    );
  }
  const to = join(dir, "out");
  await convert(from, to, "https://example.convex.cloud");
  const files = await readdir(to);
  project.provide("skillFile", FILE);
  project.provide(
    "importParts",
    Object.fromEntries(
      await Promise.all(
        files.map(async (f) => [f, await readFile(join(to, f), "utf8")]),
      ),
    ),
  );
  // Runs here because it needs Node: a wrong folder must not look like an empty
  // catalog.
  await rm(join(from, "skillAudits"), { recursive: true });
  const partial = await convert(from, to, "").catch((e: Error) => e);
  if (!(partial instanceof Error)) {
    throw new Error("convert() accepted an export with a table missing");
  }
  await rm(dir, { recursive: true });
}

// Fills the local database and file store the e2e suite runs on (playwright.config.ts)
// with a small made-up catalog, so the tests need no account, no network and no
// particular state of the live catalog. Safe to run again: it replaces its own rows.
//
// The paths the specs open are in fixtures.ts.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

// The staging Worker's names, which its config also uses locally (cloudflare.config.ts).
const DATABASE = "ee5bb5fc-b6f3-4a14-9205-b6743aede3a5";
const BUCKET = "skillbundle-staging";

const manifest = createRequire(import.meta.url).resolve("cf/package.json");
const { default: cfPackage } = await import(`file://${manifest}`, {
  with: { type: "json" },
});
const cf = resolve(dirname(manifest), cfPackage.bin.cf);

/** Always `--local`: this must never write to the deployed database. */
function run(...args) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [cf, ...args, "--local"],
    { encoding: "utf8" },
  );
  if (status !== 0) {
    console.error(stdout, stderr);
    throw new Error(`cf ${args.slice(0, 3).join(" ")} failed`);
  }
}

const DAY = 86_400_000;
const now = Date.now();
const text = (value) =>
  value === null || value === undefined
    ? "NULL"
    : typeof value === "number"
      ? String(value)
      : `'${value.replaceAll("'", "''")}'`;
const insert = (table, row) =>
  `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(text).join(", ")})`;
const sha256 = (body) => createHash("sha256").update(body).digest("hex");

const skillMd = (name, version, extra = "") =>
  `---\nname: ${name}\nversion: ${version}\ndescription: A made-up skill for the tests.\n---\n\n# ${name}\n\nUse this skill in the tests.\n${extra}`;

/** Newest version last. Most skills only have the one. */
const VERSIONS = {
  impeccable: [
    skillMd("impeccable", "1.0.0"),
    skillMd("impeccable", "1.1.0", "\nCheck the contrast first.\n"),
    skillMd(
      "impeccable",
      "2.0.0",
      `\nCheck the contrast first.\nThen check the spacing.\n${["Colour", "Type", "Motion"].map((name) => `\n## ${name}\n${"\nA line about it.\n".repeat(12)}`).join("")}`,
    ),
  ],
};

const skill = (source, skillId, installs, row = {}) => ({
  source,
  skill_id: skillId,
  name: skillId,
  installs,
  ...row,
});
const VERCEL = { curated_owner: "vercel-labs" };
const FEISHU = { curated_owner: "open.feishu.cn" };
// One repo renamed, and another with the same file, for the Copies tab.
const RENAMED = { github_repo_id: 7, repo_live_name: "acme/new-name" };

const SKILLS = [
  skill("vercel-labs/skills", "find-skills", 4_900_000, VERCEL),
  skill("vercel-labs/skills", "write-skills", 12_000, {
    ...VERCEL,
    // Long enough to be cut short on its page.
    description: `A made-up skill for the tests. ${"It goes on for a while. ".repeat(40)}This is the end.`,
  }),
  skill("vercel-labs/agent-browser", "agent-browser", 2_300_000, VERCEL),
  skill("open.feishu.cn", "lark-doc", 1_000_000, FEISHU),
  skill("open.feishu.cn", "lark-sheets", 990_000, FEISHU),
  skill("pbakaus/impeccable", "impeccable", 150_000),
  skill("acme/colons", "react:components", 20_000),
  skill("acme/new-name", "copied", 9000, RENAMED),
  skill("acme/old-name", "copied", 4000, RENAMED),
  skill("someone/fork", "copied", 300, {
    github_repo_id: 8,
    repo_live_name: "someone/fork",
  }),
  // Enough for the popular list to have five pages.
  ...Array.from({ length: 120 }, (_, i) =>
    skill("example/many", `skill-${i + 1}`, 200 - i),
  ),
];

const files = new Map();
const sql = [
  // Everything else goes with its skill (ON DELETE CASCADE).
  "DELETE FROM skills",
  "DELETE FROM curated_owners",
  "DELETE FROM well_known_indexes",
];
SKILLS.forEach((row, i) => {
  const id = i + 1;
  const versions = VERSIONS[row.skill_id] ?? [skillMd(row.skill_id, "1.0.0")];
  const latest = versions.at(-1);
  const isGitHub = row.source.includes("/");
  sql.push(
    insert("skills", {
      id,
      description: "A made-up skill for the tests.",
      created_at: now - 90 * DAY,
      origin: "all-time",
      install_rank: id,
      last_seen_at: now,
      counted_day: new Date(now).toISOString().slice(0, 10),
      content_hash: sha256(latest),
      content_fetched_at: now,
      content_updated_at: now - DAY,
      skill_md_url: isGitHub
        ? `https://raw.githubusercontent.com/${row.source}/main/skills/${row.skill_id}/SKILL.md`
        : null,
      worst_audit_status: "pass",
      tags: '["frontend"]',
      primary_category: "frontend",
      ...row,
    }),
    insert("skill_content", { skill: id, body: latest.split("---\n\n")[1] }),
    insert("skill_audits", {
      skill: id,
      audits: JSON.stringify([
        {
          provider: "Example",
          slug: "example",
          status: "pass",
          riskLevel: "LOW",
          summary: "Nothing found.",
          auditedAt: new Date(now).toISOString(),
        },
      ]),
    }),
    // 14 and 7 are the days a skill with three versions changed, below.
    ...[30, 20, 14, 10, 7].map((ago) =>
      insert("install_history", {
        skill: id,
        day: new Date(now - ago * DAY).toISOString().slice(0, 10),
        installs: Math.max(0, row.installs - ago),
      }),
    ),
  );
  versions.forEach((body, v) => {
    const hash = sha256(body);
    // Only these are ever opened: a row can show a diff once there are two.
    if (versions.length > 1) files.set(hash, body);
    sql.push(
      insert("skill_versions", {
        skill: id,
        changed_at: now - (versions.length - v) * 7 * DAY,
        file_hash: hash,
        file_bytes: Buffer.byteLength(body),
        content_hash: hash,
        previous_content_hash: v > 0 ? sha256(versions[v - 1]) : null,
        frontmatter_version: body.match(/version: (.*)/)[1],
        previous_frontmatter_version:
          v > 0 ? versions[v - 1].match(/version: (.*)/)[1] : null,
        description_changed: 0,
        content_changed: 1,
        is_baseline: v === 0 ? 1 : 0,
      }),
    );
  });
});
sql.push(
  insert("curated_owners", {
    owner: "vercel-labs",
    skill_count: 3,
    repo_count: 2,
  }),
  insert("curated_owners", {
    owner: "open.feishu.cn",
    skill_count: 2,
    repo_count: 1,
  }),
  insert("well_known_indexes", {
    source: "open.feishu.cn",
    base_path: "",
    index_url: "https://open.feishu.cn/.well-known/skills/index.json",
    skill_names: '["lark-doc","lark-sheets"]',
    checked_at: now,
  }),
);

run("d1", "migrations", "apply", DATABASE, "--dir", "jobs/migrations");
// Windows allows a command line about 32,000 characters.
for (let rest = sql; rest.length > 0;) {
  let n = 0;
  for (let size = 0; n < rest.length && size < 20_000; n++) {
    size += rest[n].length;
  }
  run("d1", "raw", DATABASE, "--sql", rest.slice(0, n).join(";\n"));
  rest = rest.slice(n);
}
for (const [hash, body] of files) {
  const key = `versions/${hash}`;
  // `=`, because a file starts with dashes and would be read as an option.
  run("r2", "objects", "put", key, "--bucket-name", BUCKET, `--body=${body}`);
}
console.log(`Seeded ${SKILLS.length} skills and ${files.size} files.`);

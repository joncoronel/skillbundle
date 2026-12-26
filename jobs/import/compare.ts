/**
 * Compares random skills in D1 with the Convex export they came from:
 *
 *   node jobs/import/compare.ts <export folder> <database id> [how many]
 *
 * Reads the export on its own and shares no code with convert.ts, so a mistake
 * there shows up here. DELETE with the rest of this folder.
 */
import { spawnSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { createInterface } from "node:readline";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

const [folder, database, howMany = "200"] = process.argv.slice(2);
if (!folder || !database) {
  console.error(
    "node jobs/import/compare.ts <export folder> <database id> [how many]",
  );
  process.exit(1);
}

async function* docs(table: string): AsyncGenerator<Doc> {
  const input = createReadStream(join(folder, table, "documents.jsonl"));
  for await (const line of createInterface({ input })) {
    if (line) yield JSON.parse(line);
  }
}

function query(sql: string): Doc[] {
  const run = spawnSync(
    process.execPath,
    ["node_modules/cf/bin/cf", "d1", "query", database, `--sql=${sql}`],
    { encoding: "utf8", maxBuffer: 1 << 28 },
  );
  const start = run.stdout.search(/^[[{]/m);
  if (start < 0) throw new Error(run.stderr || run.stdout);
  const parsed = JSON.parse(run.stdout.slice(start));
  const [result] = Array.isArray(parsed) ? parsed : parsed.result;
  return result.results;
}

const all: { id: string; source: string; skillId: string }[] = [];
for await (const s of docs("skills")) {
  all.push({ id: s._id, source: s.source, skillId: s.skillId });
}
const picked = new Map<string, Doc>();
while (picked.size < Math.min(Number(howMany), all.length)) {
  const s = all[Math.floor(Math.random() * all.length)];
  picked.set(s.id, { days: [], versions: [] });
}
for await (const s of docs("skills")) {
  const p = picked.get(s._id);
  if (p) p.skill = s;
}
for await (const s of docs("skillSummaries")) {
  const p = picked.get(s.skillDocId);
  if (p) p.summary = s;
}
for await (const a of docs("skillAudits")) {
  const p = picked.get(a.skillDocId);
  if (p) p.audits = a.audits;
}
for await (const d of docs("skillSnapshots")) {
  picked.get(d.skillDocId)?.days.push([d.day, d.installs]);
}
for await (const v of docs("skillVersions")) {
  picked.get(v.skillDocId)?.versions.push(v.syncHash);
}
for await (const e of docs("skillEmbeddings")) {
  const p = picked.get(e.skillId);
  if (p && !e.isDelisted) p.embedded = true;
}

const md5 = (s: string) => createHash("md5").update(s).digest("hex");
const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;
const wrong: string[] = [];
let compared = 0;
const entries = [...picked.values()];
for (let i = 0; i < entries.length; i += 25) {
  const page = entries.slice(i, i + 25);
  const rows = query(
    `SELECT s.*, c.body, a.audits,
       (SELECT json_group_array(json_array(day, installs))
        FROM (SELECT * FROM install_history h WHERE h.skill = s.id ORDER BY day)) AS history,
       (SELECT json_group_array(content_hash)
        FROM (SELECT * FROM skill_versions v WHERE v.skill = s.id ORDER BY changed_at)) AS versions
     FROM skills s
     LEFT JOIN skill_content c ON c.skill = s.id
     LEFT JOIN skill_audits a ON a.skill = s.id
     WHERE ${page.map((p) => `(s.source = ${quote(p.skill.source)} AND s.skill_id = ${quote(p.skill.skillId)})`).join(" OR ")}`,
  );
  for (const p of page) {
    const name = `${p.skill.source}/${p.skill.skillId}`;
    const row = rows.find(
      (r) => r.source === p.skill.source && r.skill_id === p.skill.skillId,
    );
    if (!row) {
      wrong.push(`${name}: missing`);
      continue;
    }
    const shown = p.summary ?? p.skill;
    const same = (field: string, got: unknown, want: unknown) => {
      compared++;
      const a = JSON.stringify(got ?? null);
      const b = JSON.stringify(want ?? null);
      if (a !== b) {
        wrong.push(
          `${name}: ${field} is ${a.slice(0, 80)}, not ${b.slice(0, 80)}`,
        );
      }
    };
    same("name", row.name, shown.name);
    same("description", row.description, shown.description);
    same("installs", row.installs, shown.installs);
    same("rank", row.install_rank, shown.installRank);
    same("origin", row.origin, p.skill.leaderboard);
    same("delisted", row.is_delisted === 1, shown.isDelisted ?? false);
    same("duplicate", row.is_duplicate === 1, shown.isDuplicate ?? false);
    same("curated owner", row.curated_owner, shown.curatedOwner);
    same("url", row.skill_md_url, shown.skillMdUrl);
    same("hash", row.content_hash, shown.syncHash);
    same("audit status", row.worst_audit_status, shown.worstAuditStatus);
    same("vector", row.has_embedding === 1, p.embedded ?? false);
    same(
      "needs content",
      row.needs_content_fetch === 1,
      shown.needsContentFetch ?? false,
    );
    same("tags", JSON.parse(row.tags ?? "null"), shown.tags);
    same("category", row.primary_category, p.skill.primaryCategory);
    same("audits", JSON.parse(row.audits ?? "null"), p.audits);
    same("text", md5(row.body ?? ""), md5(p.skill.content ?? ""));
    same("versions", JSON.parse(row.versions).sort(), p.versions.sort());
    // Filling the gaps back in has to give every day Convex had.
    const history: [string, number][] = JSON.parse(row.history);
    for (const [day, installs] of p.days) {
      const last = history.filter(([d]) => d <= day).at(-1);
      same(`installs on ${day}`, last?.[1], installs);
    }
  }
}
console.log(
  `${entries.length} skills, ${compared} values compared, ${wrong.length} wrong`,
);
for (const w of wrong.slice(0, 30)) console.log(w);
process.exit(wrong.length > 0 ? 1 : 0);

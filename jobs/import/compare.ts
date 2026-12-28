/**
 * Compares random skills in D1 with the Convex export they came from:
 *
 *   node jobs/import/compare.ts <export folder> <database id> [how many]
 *
 * It doesn't download SKILL.md files: R2 checked each one against its hash when
 * ImportFiles stored it, and this checks the hashes.
 *
 * It shares only the line reader with convert.ts. What each column should hold is
 * worked out again here, so a mistake there shows up. Goes when convert.ts does.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appDay } from "../../convex/lib/appDay.ts";
import { readTable, type Doc } from "./read-export.ts";

const [folder, database, howMany = "200"] = process.argv.slice(2);
if (!folder || !database) {
  console.error(
    "node jobs/import/compare.ts <export folder> <database id> [how many]",
  );
  process.exit(1);
}

function cf(...args: string[]): Buffer {
  const run = spawnSync(process.execPath, ["node_modules/cf/bin/cf", ...args], {
    maxBuffer: 1 << 28,
  });
  if (run.status !== 0) throw new Error(run.stderr.toString());
  return run.stdout;
}

function query(sql: string): Doc[] {
  const out = cf("d1", "query", database, `--sql=${sql}`).toString();
  const parsed = JSON.parse(out.slice(out.search(/^[[{]/m)));
  const [result] = Array.isArray(parsed) ? parsed : parsed.result;
  return result.results;
}

type Picked = {
  skill: Doc;
  summary?: Doc;
  audit?: Doc;
  embedded?: boolean;
  days: { day: string; installs: number }[];
  versions: Doc[];
};

// Up to half of them from skills with a version, or a catalog where few have one
// would leave versions unchecked.
const shuffled = (ids: string[]) => ids.sort(() => Math.random() - 0.5);
const all: string[] = [];
for await (const s of readTable(folder, "skills")) all.push(s._id);
const versioned = new Set<string>();
for await (const v of readTable(folder, "skillVersions")) {
  versioned.add(v.skillDocId);
}
const total = Math.min(Number(howMany), all.length);
const wanted = new Set(shuffled([...versioned]).slice(0, total / 2));
for (const id of shuffled(all)) {
  if (wanted.size >= total) break;
  wanted.add(id);
}
const picked = new Map<string, Picked>();
for await (const skill of readTable(folder, "skills")) {
  if (wanted.has(skill._id)) {
    picked.set(skill._id, { skill, days: [], versions: [] });
  }
}
for await (const s of readTable(folder, "skillSummaries")) {
  const p = picked.get(s.skillDocId);
  if (p) p.summary = s;
}
for await (const a of readTable(folder, "skillAudits")) {
  const p = picked.get(a.skillDocId);
  if (p) p.audit = a;
}
for await (const e of readTable(folder, "skillEmbeddings")) {
  const p = picked.get(e.skillId);
  if (p && !e.isDelisted) p.embedded = true;
}
for await (const { skillDocId, day, installs } of readTable(
  folder,
  "skillSnapshots",
)) {
  picked.get(skillDocId)?.days.push({ day, installs });
}
for await (const v of readTable(folder, "skillVersions")) {
  picked.get(v.skillDocId)?.versions.push(v);
}
const fileHash = new Map<string, string>();
for await (const f of readTable(folder, "_storage")) {
  fileHash.set(f._id, Buffer.from(f.sha256, "base64").toString("hex"));
}

const bool = (v: unknown) => (v === true ? 1 : 0);
const ms = (v: number | undefined) => (v === undefined ? null : Math.floor(v));
const sha = (s: string | Buffer) =>
  createHash("sha256").update(s).digest("hex");

/** What each column of `skills` should hold. JSON columns are parsed. */
function expected({ skill, summary, embedded, days }: Picked): Doc {
  const shown = summary ?? skill;
  const seen = shown.lastSeenInApi ?? skill._creationTime;
  const last = [...days].sort((a, b) => (a.day < b.day ? -1 : 1)).at(-1);
  // A count newer than the last snapshot belongs to the day it was seen.
  const isNewer = last && last.installs !== shown.installs;
  return {
    source: shown.source,
    skill_id: shown.skillId,
    name: shown.name,
    description: shown.description,
    created_at: ms(skill._creationTime),
    origin: skill.leaderboard,
    installs: shown.installs,
    counted_day: isNewer && appDay(seen) > last.day ? appDay(seen) : last?.day,
    install_rank: summary?.installRank,
    trending_rank: summary?.trendingRank,
    trending_installs: summary?.trendingInstalls,
    hot_rank: summary?.hotRank,
    hot_change: summary?.hotChange,
    hot_installs_yesterday: summary?.hotInstallsYesterday,
    last_seen_at: ms(seen),
    is_delisted: bool(shown.isDelisted),
    is_duplicate: bool(shown.isDuplicate),
    is_github_only: bool(shown.isGitHubOnly),
    is_public_add: bool(skill.publicAdd),
    curated_owner: shown.curatedOwner,
    skill_md_url: shown.skillMdUrl,
    content_hash: shown.syncHash ?? skill.syncHash,
    github_blob_sha: shown.githubBlobSha,
    content_fetched_at: ms(shown.contentFetchedAt),
    content_updated_at: ms(shown.contentUpdatedAt ?? skill.contentUpdatedAt),
    needs_discovery: bool(shown.needsDiscovery),
    needs_content_fetch: bool(shown.needsContentFetch),
    has_content_fetch_error: bool(shown.hasContentFetchError),
    discovery_fail_count: shown.discoveryFailCount ?? 0,
    content_fetch_fail_count: skill.contentFetchFailCount ?? 0,
    needs_audit: bool(shown.needsAudit),
    audit_fetched_at: ms(shown.auditFetchedAt),
    worst_audit_status: shown.worstAuditStatus,
    worst_audit_risk_level: shown.worstAuditRiskLevel,
    needs_embedding: bool(shown.needsEmbedding),
    has_embedding: bool(embedded),
    embedding_mode: summary?.embeddingMode,
    embedding_skip_reason: shown.embeddingSkipReason,
    needs_tagging: bool(skill.needsTagging),
    tags: shown.tags,
    tag_scores: skill.tagScores,
    primary_category: skill.primaryCategory,
    primary_category_confidence: skill.primaryCategoryConfidence,
    tags_model: skill.tagsModel,
    tags_version: skill.tagsVersion,
    tagged_at: ms(skill.taggedAt),
    tag_skip_reason: skill.tagSkipReason,
    needs_repo_resolution: bool(summary?.needsRepoResolution),
    github_repo_id: summary?.githubRepoId,
    repo_live_name: summary?.repoLiveName,
    copy_count: summary?.copyCount,
  };
}

const expectedVersion = (v: Doc) => ({
  changed_at: ms(v.changedAt),
  file_hash: fileHash.get(v.rawStorageId),
  file_bytes: v.rawBytes,
  content_hash: v.syncHash,
  previous_content_hash: v.previousSyncHash ?? null,
  frontmatter_version: v.frontmatterVersion ?? null,
  previous_frontmatter_version: v.previousFrontmatterVersion ?? null,
  description_before: v.descriptionBefore ?? null,
  description_after: v.descriptionAfter ?? null,
  description_changed: bool(v.descriptionChanged),
  content_changed: bool(v.contentChanged),
  is_baseline: bool(v.isBaseline),
});
const VERSION_COLUMNS = Object.keys(expectedVersion({}));

const JSON_COLUMNS = new Set(["tags", "tag_scores"]);
const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;
const wrong: string[] = [];
let compared = 0;
let versionsCompared = 0;
let daysCompared = 0;

function same(what: string, got: unknown, want: unknown) {
  compared++;
  const [a, b] = [got, want].map((v) => JSON.stringify(v ?? null));
  if (a !== b)
    wrong.push(`${what} is ${a.slice(0, 80)}, not ${b.slice(0, 80)}`);
}

const entries = [...picked.values()];
for (let i = 0; i < entries.length; i += 25) {
  const page = entries.slice(i, i + 25);
  const rows = query(
    `SELECT s.*, c.body, a.audits, a.previous_worst_status,
       a.previous_worst_risk_level, a.worst_status_changed_at,
       (SELECT json_group_array(json_array(day, installs))
        FROM (SELECT * FROM install_history h WHERE h.skill = s.id ORDER BY day)) AS history,
       (SELECT json_group_array(json_object(${VERSION_COLUMNS.map((c) => `'${c}', ${c}`).join(", ")}))
        FROM (SELECT * FROM skill_versions v WHERE v.skill = s.id ORDER BY changed_at, content_hash)) AS versions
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
      wrong.push(`${name} is missing`);
      continue;
    }
    const want = expected(p);
    for (const [column, value] of Object.entries(want)) {
      const got = JSON_COLUMNS.has(column)
        ? JSON.parse(row[column] ?? "null")
        : row[column];
      same(`${name}: ${column}`, got, value);
    }
    // A column added to the table but not here would go unchecked.
    for (const column of Object.keys(row)) {
      const extra = ["id", "body", "audits", "history", "versions"];
      if (column in want || extra.includes(column)) continue;
      if (/^previous_worst|^worst_status_changed/.test(column)) continue;
      throw new Error(`compare.ts doesn't check ${column}`);
    }

    same(`${name}: text`, sha(row.body ?? ""), sha(p.skill.content ?? ""));
    same(`${name}: audits`, JSON.parse(row.audits ?? "null"), p.audit?.audits);
    same(
      `${name}: previous verdict`,
      [
        row.previous_worst_status,
        row.previous_worst_risk_level,
        row.worst_status_changed_at,
      ],
      [
        p.audit?.previousWorstStatus ?? null,
        p.audit?.previousWorstRiskLevel ?? null,
        ms(p.audit?.worstStatusChangedAt),
      ],
    );

    const versions = p.versions.map(expectedVersion);
    const order = (v: Doc) => `${v.changed_at} ${v.content_hash}`;
    versions.sort((a, b) => (order(a) < order(b) ? -1 : 1));
    versionsCompared += versions.length;
    same(`${name}: versions`, JSON.parse(row.versions), versions);

    // Filling the gaps has to give back every day Convex had, except that a
    // chart ends on the skill's current count.
    const history: [string, number][] = JSON.parse(row.history);
    const lastDay = p.days
      .map((d) => d.day)
      .sort()
      .at(-1)!;
    // The converter puts the current count on the last day when the skill wasn't
    // seen after it. If that equals the day before, no row is left for the day.
    const endsOnLastDay = (history.at(-1)?.[0] ?? "") <= lastDay;
    for (const { day, installs } of p.days) {
      daysCompared++;
      const got = history.filter(([d]) => d <= day).at(-1)?.[1];
      if (day === lastDay && endsOnLastDay && got === want.installs) continue;
      same(`${name}: installs on ${day}`, got, installs);
    }
    if (p.days.length > 0) {
      same(`${name}: last count`, history.at(-1)?.[1], want.installs);
    }
  }
}

console.log(
  `${entries.length} skills, ${daysCompared} days, ${versionsCompared} versions, ` +
    `${compared} values: ${wrong.length} wrong`,
);
for (const w of wrong.slice(0, 30)) console.log(w);
process.exit(wrong.length > 0 ? 1 : 0);

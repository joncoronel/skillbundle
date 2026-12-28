/**
 * Turns an unzipped `npx convex export` into files the ImportData Workflow loads
 * (plans/012-move-off-convex.md, step 2):
 *
 *   node jobs/import/convert.ts <export folder> <output folder> <Convex URL>
 *
 * The SKILL.md files are only listed, never read. ImportFiles fetches them from
 * Convex itself, so that text strangers wrote, some of it malicious, doesn't end
 * up as 200,000 files on someone's computer. Antivirus software also removed some
 * of them there.
 *
 * Reads only the tables below. The account, session and token tables an export
 * can also hold are never opened. Keep both folders outside the repo.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { appDay } from "../../convex/lib/appDay.ts";
import type {
  FileRow,
  Kind,
  Manifest,
  Row,
  Table,
  VectorRow,
} from "./format.ts";
import { readTable, type Doc } from "./read-export.ts";

// D1 takes a table part as one bound value, and a value can be 2 MB.
const TABLE_PART_BYTES = 1_800_000;
const FILES_PER_PART = 2500;
/** Vectorize takes at most 1,000 at a time from a Worker. */
const VECTORS_PER_PART = 1000;

export async function convert(from: string, to: string, convexUrl: string) {
  await mkdir(to, { recursive: true });
  const id = randomUUID();
  const parts: Manifest["parts"] = [];
  const totals: Manifest["totals"] = {};
  /** Things worth reading before trusting the copy. */
  const notes: Record<string, number> = {};
  const note = (what: string) => (notes[what] = (notes[what] ?? 0) + 1);

  const docs = (table: string) => readTable(from, table);

  /** Collects rows into files no bigger than the loader can take at once. */
  function writer<R>(kind: Kind, maxBytes: number, maxRows = Infinity) {
    let rows: string[] = [];
    let bytes = 2;
    let part = 0;
    const flush = async () => {
      if (rows.length === 0) return;
      // The id keeps a part of an earlier conversion from being loaded instead
      // when one of ours fails to upload.
      const key = `${id}-${kind}-${String(part++).padStart(5, "0")}.json`;
      await writeFile(join(to, key), `[${rows.join(",")}]`);
      parts.push({ key, kind, rows: rows.length });
      totals[kind] = (totals[kind] ?? 0) + rows.length;
      rows = [];
      bytes = 2;
    };
    return {
      add: async (row: R) => {
        const json = JSON.stringify(row);
        const size = Buffer.byteLength(json) + 1;
        if (size + 2 > maxBytes) {
          throw new Error(
            `A ${kind} row is ${size} bytes: ${json.slice(0, 200)}`,
          );
        }
        if (bytes + size > maxBytes || rows.length >= maxRows) await flush();
        rows.push(json);
        bytes += size;
      },
      flush,
    };
  }
  const tableWriter = <T extends Table>(table: T) =>
    writer<Row<T>>(table, TABLE_PART_BYTES);

  // New ids follow the order rows were created in, so the lowest is the oldest.
  const created: { id: string; at: number }[] = [];
  const names = new Set<string>();
  for await (const s of docs("skills")) {
    // D1 allows one row per skill. Convex only assumed it.
    const name = `${s.source}/${s.skillId}`;
    if (names.has(name)) throw new Error(`Two skill rows for ${name}`);
    names.add(name);
    created.push({ id: s._id, at: s._creationTime });
  }
  created.sort((a, b) => a.at - b.at);
  const ids = new Map(created.map(({ id }, i) => [id, i + 1]));

  const summaries = new Map<string, Doc>();
  for await (const s of docs("skillSummaries")) summaries.set(s.skillDocId, s);

  const vectors = writer<VectorRow>("vectors", Infinity, VECTORS_PER_PART);
  const embedded = new Set<number>();
  for await (const e of docs("skillEmbeddings")) {
    const skill = ids.get(e.skillId);
    if (skill === undefined) note("vectors without a skill, skipped");
    else if (e.isDelisted) note("vectors of delisted skills, skipped");
    else if (embedded.has(skill)) note("second vectors for a skill, skipped");
    else {
      embedded.add(skill);
      await vectors.add({ id: String(skill), values: e.embedding });
    }
  }
  await vectors.flush();

  // Read before the skills, which say when they were last counted.
  // Days as numbers, or six million strings.
  const days = new Map<number, { day: number; installs: number }[]>();
  for await (const s of docs("skillSnapshots")) {
    const skill = ids.get(s.skillDocId);
    if (skill === undefined) {
      note("install counts without a skill, skipped");
      continue;
    }
    const list = days.get(skill);
    const row = { day: dayNumber(s.day), installs: s.installs };
    if (list) list.push(row);
    else days.set(skill, [row]);
  }
  for (const list of days.values()) list.sort((a, b) => a.day - b.day);

  const skills = tableWriter("skills");
  const content = tableWriter("skill_content");
  const current = new Map<number, { installs: number; day: number }>();
  for await (const doc of docs("skills")) {
    const id = ids.get(doc._id)!;
    const summary = summaries.get(doc._id);
    if (!summary) note("skills without a summary, copied from the skill alone");
    // Where the two rows disagree the summary wins, because lists and cards read
    // it, so it is what the site shows. That includes a field it left out.
    const s: Doc = summary ?? doc;
    const lastSeen = s.lastSeenInApi ?? doc._creationTime;
    for (const field of MIRRORED) {
      if (summary && json(summary[field]) !== json(doc[field])) {
        note(`${field} differs between skill and summary`);
      }
    }
    const seenDay = dayNumber(appDay(lastSeen));
    current.set(id, { installs: s.installs, day: seenDay });
    // Where its chart ends, which below can be the day it was last seen.
    const counted = days.get(id)?.at(-1);
    const countedDay =
      counted && counted.installs !== s.installs
        ? Math.max(counted.day, seenDay)
        : counted?.day;
    await skills.add({
      id,
      source: s.source,
      skill_id: s.skillId,
      name: s.name,
      description: s.description ?? null,
      created_at: Math.floor(doc._creationTime),
      origin: doc.leaderboard,
      installs: s.installs,
      counted_day: countedDay === undefined ? null : dayText(countedDay),
      install_rank: s.installRank ?? null,
      trending_rank: s.trendingRank ?? null,
      trending_installs: s.trendingInstalls ?? null,
      hot_rank: s.hotRank ?? null,
      hot_change: s.hotChange ?? null,
      hot_installs_yesterday: s.hotInstallsYesterday ?? null,
      last_seen_at: Math.floor(lastSeen),
      is_delisted: flag(s.isDelisted),
      is_duplicate: flag(s.isDuplicate),
      is_github_only: flag(s.isGitHubOnly),
      is_public_add: flag(doc.publicAdd),
      curated_owner: s.curatedOwner ?? null,
      skill_md_url: s.skillMdUrl ?? null,
      // These two were added to the summary late, so it can be missing them.
      content_hash: s.syncHash ?? doc.syncHash ?? null,
      github_blob_sha: s.githubBlobSha ?? null,
      content_fetched_at: time(s.contentFetchedAt),
      content_updated_at: time(s.contentUpdatedAt ?? doc.contentUpdatedAt),
      needs_discovery: flag(s.needsDiscovery),
      needs_content_fetch: flag(s.needsContentFetch),
      has_content_fetch_error: flag(s.hasContentFetchError),
      discovery_fail_count: s.discoveryFailCount ?? 0,
      content_fetch_fail_count: doc.contentFetchFailCount ?? 0,
      needs_audit: flag(s.needsAudit),
      audit_fetched_at: time(s.auditFetchedAt),
      worst_audit_status: s.worstAuditStatus ?? null,
      worst_audit_risk_level: s.worstAuditRiskLevel ?? null,
      needs_embedding: flag(s.needsEmbedding),
      // From the vectors themselves, so the flag can't promise one we don't have.
      has_embedding: flag(embedded.has(id)),
      embedding_mode: s.embeddingMode ?? null,
      embedding_skip_reason: s.embeddingSkipReason ?? null,
      needs_tagging: flag(doc.needsTagging),
      tags: json(s.tags),
      tag_scores: json(doc.tagScores),
      primary_category: doc.primaryCategory ?? null,
      primary_category_confidence: doc.primaryCategoryConfidence ?? null,
      tags_model: doc.tagsModel ?? null,
      tags_version: doc.tagsVersion ?? null,
      tagged_at: time(doc.taggedAt),
      tag_skip_reason: doc.tagSkipReason ?? null,
      needs_repo_resolution: flag(s.needsRepoResolution),
      github_repo_id: s.githubRepoId ?? null,
      repo_live_name: s.repoLiveName ?? null,
      copy_count: s.copyCount ?? null,
    });
    if (doc.content) await content.add({ skill: id, body: doc.content });
  }
  await skills.flush();
  await content.flush();

  const history = tableWriter("install_history");
  for (const [skill, list] of days) {
    // The sync only writes history when a count moves away from the one on the
    // skill, so a chart that ends on another number would stay there.
    const now = current.get(skill)!;
    const latest = list[list.length - 1];
    if (latest.installs !== now.installs) {
      note("charts that ended on another count, current one added");
      if (now.day > latest.day) list.push(now);
      else latest.installs = now.installs;
    }
    let last: number | undefined;
    for (const { day, installs } of list) {
      if (installs === last) continue;
      last = installs;
      await history.add({
        skill,
        day: dayText(day),
        installs,
      });
    }
  }
  await history.flush();

  const stored = new Map<
    string,
    { hash: string; size: number; convexId: string }
  >();
  for await (const f of docs("_storage")) {
    stored.set(f._id, {
      hash: Buffer.from(f.sha256, "base64").toString("hex"),
      size: f.size,
      convexId: f.internalId,
    });
  }
  const versions = tableWriter("skill_versions");
  const files = writer<FileRow>("files", Infinity, FILES_PER_PART);
  const written = new Set<string>();
  let versionId = 0;
  for await (const v of docs("skillVersions")) {
    const skill = ids.get(v.skillDocId);
    const file = stored.get(v.rawStorageId);
    if (skill === undefined || !file) {
      note(`versions without a ${file ? "skill" : "file"}, skipped`);
      continue;
    }
    if (!written.has(file.hash)) {
      written.add(file.hash);
      await files.add({ hash: file.hash, convexId: file.convexId });
    }
    await versions.add({
      id: ++versionId,
      skill,
      changed_at: Math.floor(v.changedAt),
      file_hash: file.hash,
      file_bytes: file.size,
      content_hash: v.syncHash,
      previous_content_hash: v.previousSyncHash ?? null,
      frontmatter_version: v.frontmatterVersion ?? null,
      previous_frontmatter_version: v.previousFrontmatterVersion ?? null,
      description_before: v.descriptionBefore ?? null,
      description_after: v.descriptionAfter ?? null,
      description_changed: flag(v.descriptionChanged),
      content_changed: flag(v.contentChanged),
      is_baseline: flag(v.isBaseline),
    });
  }
  await versions.flush();
  await files.flush();

  const audits = tableWriter("skill_audits");
  for await (const a of docs("skillAudits")) {
    const skill = ids.get(a.skillDocId);
    if (skill === undefined) {
      note("audits without a skill, skipped");
      continue;
    }
    await audits.add({
      skill,
      audits: JSON.stringify(a.audits),
      previous_worst_status: a.previousWorstStatus ?? null,
      previous_worst_risk_level: a.previousWorstRiskLevel ?? null,
      worst_status_changed_at: time(a.worstStatusChangedAt),
    });
  }
  await audits.flush();

  async function copy<T extends Table>(
    table: T,
    convexTable: string,
    row: (d: Doc) => Row<T>,
  ) {
    const w = tableWriter(table);
    for await (const d of docs(convexTable)) await w.add(row(d));
    await w.flush();
  }
  await copy("held_sources", "heldSources", (d) => ({
    source: d.source,
    status: d.status,
    held_at: Math.floor(d.heldAt),
    decided_at: time(d.decidedAt),
    skill_id: d.skillId,
    installs: d.installs,
    account_created: d.accountCreated ?? null,
    account_gone: flag(d.accountGone),
    same_day_batch: flag(d.sameDayBatch),
  }));
  await copy("curated_owners", "curatedOwnerSummaries", (d) => ({
    owner: d.owner,
    skill_count: d.skillCount,
    repo_count: d.repoCount,
  }));
  await copy("well_known_indexes", "wellKnownIndexes", (d) => ({
    source: d.source,
    base_path: d.basePath ?? null,
    index_url: d.indexUrl,
    skill_names: JSON.stringify(d.skillNames),
    checked_at: Math.floor(d.checkedAt),
  }));
  await copy("repo_sweeps", "repoSweepState", (d) => ({
    repo: d.repo,
    branch: d.branch,
    etag: d.etag ?? null,
    swept_at: Math.floor(d.sweptAt),
  }));
  await copy("repo_identities", "githubRepoResolution", (d) => ({
    repo: d.repo,
    repo_id: d.repoId,
    live_name: d.liveName,
    resolved_at: Math.floor(d.resolvedAt),
  }));

  const manifest: Manifest = { id, convexUrl, parts, totals };
  await writeFile(join(to, "manifest.json"), JSON.stringify(manifest));
  return { manifest, notes };
}

/** Kept on both of a skill's Convex rows. */
const MIRRORED = [
  "name",
  "description",
  "installs",
  "lastSeenInApi",
  "isDelisted",
  "isDuplicate",
  "isGitHubOnly",
  "curatedOwner",
  "skillMdUrl",
  "syncHash",
  "githubBlobSha",
  "contentFetchedAt",
  "contentUpdatedAt",
  "needsDiscovery",
  "needsContentFetch",
  "hasContentFetchError",
  "discoveryFailCount",
  "needsAudit",
  "auditFetchedAt",
  "worstAuditStatus",
  "worstAuditRiskLevel",
  "needsEmbedding",
  "embeddingSkipReason",
  "tags",
];

const dayNumber = (day: string) => Date.parse(day) / 86_400_000;
const dayText = (day: number) =>
  new Date(day * 86_400_000).toISOString().slice(0, 10);
const flag = (v: unknown) => (v ? 1 : 0);
/** Convex times can carry fractions of a millisecond. */
const time = (v: number | undefined) =>
  v === undefined ? null : Math.floor(v);
const json = (v: unknown) => (v === undefined ? null : JSON.stringify(v));

// Run by hand, not imported by the tests.
if (process.argv[1]?.endsWith("convert.ts")) {
  const [from, to, convexUrl] = process.argv.slice(2);
  if (!from || !to || !convexUrl) {
    console.error(
      "node jobs/import/convert.ts <export folder> <output folder> <Convex URL>",
    );
    process.exit(1);
  }
  const { manifest, notes } = await convert(from, to, convexUrl);
  console.log({ parts: manifest.parts.length, totals: manifest.totals, notes });
}

import {
  extractBodyContent,
  extractFrontmatterDescription,
  extractFrontmatterVersion,
} from "../../convex/lib/skillMd";
import { versionFileKey } from "../../convex/lib/versionFiles";
import type { Env } from "./env";
import { queuePages } from "./queue-pages";
import { MAX_FILE_BYTES } from "./raw-files";

/** What fetching one skill's file came to. */
export type Fetched = {
  id: number;
  /** Null when there is no file there. */
  file: {
    raw: string;
    /** Of a site's skill: skills.sh's own. */ hash?: string;
  } | null;
};

type SkillRow = {
  id: number;
  source: string;
  skill_id: string;
  description: string | null;
  content_hash: string | null;
  has_content_fetch_error: number;
  content_fetch_fail_count: number;
  is_github: number;
};

export type SaveResult = { changed: number; unchanged: number; failed: number };

/** A history row holds two descriptions, and D1 takes 2 MB in a row. The longest so
 *  far has 15,347 characters. */
const MAX_DESCRIPTION = 20_000;

/**
 * Saves fetched SKILL.md files: the text, the version history and the raw file.
 * The port of Convex's `updateDescription`, `updateSkillFromDetail`,
 * `recordSkillVersion` and `markContentFetchFailed`.
 *
 * Files go to R2 before the database is written. Their key is their hash, so
 * repeating this after a failure stores nothing twice.
 */
export async function saveFiles(
  env: Env,
  fetched: Fetched[],
  now = Date.now(),
): Promise<SaveResult> {
  const { results } = await env.DB.prepare(
    `SELECT id, source, skill_id, description, content_hash,
            has_content_fetch_error, content_fetch_fail_count,
            instr(source, '/') > 0 AS is_github
     FROM skills
     WHERE id IN (SELECT value FROM json_each(?1)) AND is_delisted = 0`,
  )
    .bind(JSON.stringify(fetched.map((f) => f.id)))
    .all<SkillRow>();
  const rows = new Map(results.map((r) => [r.id, r]));

  const pages: SkillRow[] = [];
  const unchanged: number[] = [];
  const failed: { id: number; search: number }[] = [];
  const changes: Change[] = [];
  for (const { id, file } of fetched) {
    const row = rows.get(id);
    if (!row) continue;
    const bytes = file && new TextEncoder().encode(file.raw);
    if (!file || !bytes || bytes.length > MAX_FILE_BYTES) {
      // Twice in a row: maybe it moved, so look for it again. A site's address is
      // skills.sh, which has nowhere else to look.
      const search = row.is_github === 1 && row.content_fetch_fail_count >= 1;
      failed.push({ id, search: Number(search) });
      if (search === (row.has_content_fetch_error === 1)) pages.push(row);
      continue;
    }
    const fileHash = await sha256(bytes);
    const change = {
      row,
      raw: file.raw,
      bytes,
      fileHash,
      hash: file.hash ?? fileHash,
      body: extractBodyContent(file.raw),
      description:
        extractFrontmatterDescription(file.raw)?.slice(0, MAX_DESCRIPTION) ??
        null,
    };
    // A file with nothing in it is still a working one.
    const isEmpty = change.body === null && change.description === null;
    if (change.hash === row.content_hash || isEmpty) {
      unchanged.push(id);
      if (row.has_content_fetch_error === 1) pages.push(row);
      continue;
    }
    changes.push(change);
    pages.push(row);
  }

  // Copies of one file share a key, and R2 refuses two writes to it at once.
  const files = new Map(changes.map((c) => [c.fileHash, c.bytes]));
  await Promise.all(
    [...files].map(([hash, bytes]) =>
      env.FILES.put(versionFileKey(hash), bytes, {
        sha256: hash,
        httpMetadata: { contentType: "text/markdown; charset=utf-8" },
      }),
    ),
  );
  const statements = [
    ...(await writeChanges(env, changes, now)),
    // Every file that was there, changed or not.
    env.DB.prepare(
      `UPDATE skills
       SET content_fetched_at = ?2, needs_content_fetch = 0,
           content_fetch_fail_count = 0, has_content_fetch_error = 0,
           last_seen_at = CASE is_github_only WHEN 1 THEN ?2
             ELSE last_seen_at END
       WHERE id IN (SELECT value FROM json_each(?1))`,
    ).bind(
      JSON.stringify([...unchanged, ...changes.map((c) => c.row.id)]),
      now,
    ),
    env.DB.prepare(
      `UPDATE skills
       SET content_fetched_at = ?2, needs_content_fetch = 0,
           needs_discovery = j.value ->> 'search',
           skill_md_url = CASE j.value ->> 'search' WHEN 1 THEN ''
             ELSE skill_md_url END,
           has_content_fetch_error = 1 - (j.value ->> 'search'),
           content_fetch_fail_count = CASE j.value ->> 'search' WHEN 1 THEN 0
             ELSE content_fetch_fail_count + 1 END
       FROM json_each(?1) j WHERE skills.id = j.value ->> 'id'`,
    ).bind(JSON.stringify(failed), now),
    queuePages(env.DB, pages, now),
  ];
  await env.DB.batch(statements);
  return {
    changed: changes.length,
    unchanged: unchanged.length,
    failed: failed.length,
  };
}

type Change = {
  row: SkillRow;
  raw: string;
  bytes: Uint8Array;
  fileHash: string;
  hash: string;
  body: string | null;
  description: string | null;
};

/** One statement a value, because all the texts together could pass 2 MB. */
async function writeChanges(
  env: Env,
  changes: Change[],
  now: number,
): Promise<D1PreparedStatement[]> {
  if (changes.length === 0) return [];
  const { results } = await env.DB.prepare(
    `SELECT s.id, c.body, v.content_hash AS version_hash, v.frontmatter_version
     FROM json_each(?1) j
     CROSS JOIN skills s ON s.id = j.value
     LEFT JOIN skill_content c ON c.skill = s.id
     LEFT JOIN skill_versions v ON v.id = (
       SELECT id FROM skill_versions WHERE skill = s.id
       ORDER BY changed_at DESC, id DESC LIMIT 1)`,
  )
    .bind(JSON.stringify(changes.map((c) => c.row.id)))
    .all<{
      id: number;
      body: string | null;
      version_hash: string | null;
      frontmatter_version: string | null;
    }>();
  const before = new Map(results.map((r) => [r.id, r]));

  return changes.flatMap(({ row, raw, bytes, fileHash, hash, ...file }) => {
    const old = before.get(row.id);
    // Left by a parser that took a block scalar's marker for the text.
    const isBroken = row.description === "|" || row.description === ">";
    const description = file.description ?? (isBroken ? "" : row.description);
    const descriptionChanged = description !== row.description;
    const contentChanged = file.body !== null && file.body !== old?.body;
    // The vector and categories come from these two. A new `version:` line is
    // a version of the file, but no reason to pay for them again.
    const isRead = Number(descriptionChanged || contentChanged);
    // The first copy we ever took is a starting point, not a change. A skill that
    // had a hash before it had history did change.
    const isBaseline = !old?.version_hash && row.content_hash === null;

    const statements = [
      env.DB.prepare(
        `UPDATE skills
         SET description = ?2, content_hash = ?3, content_updated_at = ?4,
             needs_embedding = max(needs_embedding, ?5),
             needs_tagging = max(needs_tagging, ?5)
         WHERE id = ?1`,
      ).bind(row.id, description, hash, now, isRead),
    ];
    if (contentChanged) {
      statements.push(
        env.DB.prepare(
          `INSERT INTO skill_content (skill, body) VALUES (?1, ?2)
           ON CONFLICT (skill) DO UPDATE SET body = excluded.body`,
        ).bind(row.id, file.body),
      );
    }
    // The history already ends with this file.
    if (old?.version_hash === hash) return statements;
    statements.push(
      env.DB.prepare(
        `INSERT INTO skill_versions (
           skill, changed_at, file_hash, file_bytes,
           content_hash, previous_content_hash,
           frontmatter_version, previous_frontmatter_version,
           description_before, description_after,
           description_changed, content_changed, is_baseline)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
      ).bind(
        row.id,
        now,
        fileHash,
        bytes.length,
        hash,
        row.content_hash,
        extractFrontmatterVersion(raw),
        old?.frontmatter_version ?? null,
        isBaseline
          ? null
          : (row.description?.slice(0, MAX_DESCRIPTION) ?? null),
        file.description,
        Number(!isBaseline && descriptionChanged),
        Number(contentChanged),
        Number(isBaseline),
      ),
    );
    return statements;
  });
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

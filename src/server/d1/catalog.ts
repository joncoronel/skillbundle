import { isBlockedSource } from "@shared/blockedSources";
import { isGitHubSource, isSameSource } from "@shared/source";
import type {
  CuratedOwner,
  OrgListing,
  SkillAudits,
  SkillCopiesData,
  SkillDetail,
  SkillListRow,
  SkillRef,
  SkillVersion,
} from "@/lib/catalog-types";
import type { WellKnownIndexes } from "@/lib/install-commands";
import type { SitemapSkillRow } from "@/lib/sitemap-entries";
import type { Database } from "./database";

/**
 * The reads behind the site's pages, from D1. The tables are
 * jobs/migrations/, and the jobs Worker fills them.
 *
 * They take the database rather than importing it, so jobs/tests/site-reads.test.ts
 * can run them against a real local one.
 */

/** A row as D1 returns it: 0 and 1 for booleans, NULL for what is missing. */
export type Raw<T> = { [K in keyof T]-?: SqlValue<T[K]> };
type SqlValue<T> =
  | (undefined extends T ? null : never)
  | (NonNullable<T> extends boolean
      ? number
      : NonNullable<T> extends string | number
        ? NonNullable<T>
        : string);

/** NULL becomes a missing field. */
export function present<T>(value: T | null): T | undefined {
  return value ?? undefined;
}

export const LIST_COLUMNS = `
  source, skill_id AS skillId, name, description, installs,
  has_content_fetch_error AS hasContentFetchError,
  is_github_only AS isGitHubOnly, curated_owner AS curatedOwner,
  worst_audit_status AS worstAuditStatus, copy_count AS copyCount`;

export function toListRow(row: Raw<SkillListRow>): SkillListRow {
  return {
    source: row.source,
    skillId: row.skillId,
    name: row.name,
    description: present(row.description),
    installs: row.installs,
    hasContentFetchError: row.hasContentFetchError === 1,
    isGitHubOnly: row.isGitHubOnly === 1,
    curatedOwner: present(row.curatedOwner),
    worstAuditStatus: present(row.worstAuditStatus),
    copyCount: present(row.copyCount),
  };
}

/** One skill. A delisted skill still has its page. */
export async function getSkill(
  db: Database,
  source: string,
  skillId: string,
): Promise<SkillDetail | null> {
  if (isBlockedSource(source)) return null;
  const row = await db
    .prepare(
      `SELECT source, skill_id AS skillId, name, description, installs,
              created_at AS createdAt, content_updated_at AS contentUpdatedAt,
              has_content_fetch_error AS hasContentFetchError,
              is_delisted AS isDelisted, is_github_only AS isGitHubOnly,
              curated_owner AS curatedOwner,
              worst_audit_status AS worstAuditStatus,
              skill_md_url AS skillMdUrl, tags,
              body AS content
       FROM skills LEFT JOIN skill_content ON skill = id
       WHERE source = ?1 AND skill_id = ?2`,
    )
    .bind(source, skillId)
    .first<Raw<SkillDetail>>();
  if (!row) return null;
  return {
    source: row.source,
    skillId: row.skillId,
    name: row.name,
    description: present(row.description),
    installs: row.installs,
    createdAt: row.createdAt,
    contentUpdatedAt: present(row.contentUpdatedAt),
    hasContentFetchError: row.hasContentFetchError === 1,
    isDelisted: row.isDelisted === 1,
    isGitHubOnly: row.isGitHubOnly === 1,
    curatedOwner: present(row.curatedOwner),
    worstAuditStatus: present(row.worstAuditStatus),
    skillMdUrl: present(row.skillMdUrl),
    tags: row.tags === null ? undefined : (JSON.parse(row.tags) as string[]),
    content: present(row.content),
  };
}

/** Its security verdicts. Null until the skill has been audited. */
export async function getAudits(
  db: Database,
  source: string,
  skillId: string,
): Promise<SkillAudits | null> {
  const row = await db
    .prepare(
      `SELECT audits FROM skill_audits JOIN skills ON id = skill
       WHERE source = ?1 AND skill_id = ?2`,
    )
    .bind(source, skillId)
    .first<{ audits: string }>();
  return row && (JSON.parse(row.audits) as SkillAudits);
}

/** The most copies of either kind a page lists. */
const COPIES_LIMIT = 25;
/** How much more installed a namesake must be before the page mentions it. Low on
 *  purpose: the Dec 2026 fakes had inflated counts of their own, a fifth to a third
 *  of the skill they copied. */
const NAMESAKE_RATIO = 2;
const NAMESAKE_MIN_INSTALLS = 1000;

type CopyRow = {
  source: string;
  skillId: string;
  installs: number;
  repoLiveName: string | null;
};

/** The same skill in other places: its repo's old and new names, and other repos with
 *  the same file. A `github_repo_id` of -1 means GitHub has no such repo, and NULL that nobody has asked yet. */
export async function getSkillCopies(
  db: Database,
  source: string,
  skillId: string,
): Promise<SkillCopiesData> {
  const self = await db
    .prepare(
      `SELECT id, installs, curated_owner AS curatedOwner,
              github_repo_id AS repoId, repo_live_name AS liveName,
              content_hash AS hash
       FROM skills WHERE source = ?1 AND skill_id = ?2`,
    )
    .bind(source, skillId)
    .first<{
      id: number;
      installs: number;
      curatedOwner: string | null;
      repoId: number | null;
      liveName: string | null;
      hash: string | null;
    }>();
  if (!self) {
    return { renamedTo: null, aliases: [], forks: [], popularNamesake: null };
  }

  const copies = async (where: string, ...values: unknown[]) => {
    const { results } = await db
      .prepare(
        `SELECT source, skill_id AS skillId, installs,
                repo_live_name AS repoLiveName
         FROM skills WHERE ${where} AND source <> ?1 AND is_delisted = 0
         ORDER BY id LIMIT ${COPIES_LIMIT}`,
      )
      .bind(source, ...values)
      .all<CopyRow>();
    return results;
  };
  const hasRepo = self.repoId !== null && self.repoId > 0;
  // Until its repo is known, every repo with the same file would look like a copy.
  const isUnidentified = self.repoId === null && isGitHubSource(source);
  const [aliasRows, forkRows, popularNamesake] = await Promise.all([
    hasRepo
      ? copies("github_repo_id = ?2 AND skill_id = ?3", self.repoId, skillId)
      : [],
    self.hash && !isUnidentified
      ? copies(
          "content_hash = ?2 AND github_repo_id > 0 AND github_repo_id IS NOT ?3",
          self.hash,
          self.repoId,
        )
      : [],
    self.curatedOwner ? null : findPopularNamesake(db, source, skillId, self),
  ]);

  const aliases = aliasRows.map((r) => ({
    source: r.source,
    skillId: r.skillId,
    installs: r.installs,
    isLive: r.repoLiveName !== null && isSameSource(r.source, r.repoLiveName),
  }));
  // Only when the current name is a skill we list, or the link would be a 404.
  const live =
    self.liveName && !isSameSource(self.liveName, source)
      ? aliases.find((a) => a.isLive)
      : undefined;
  return {
    renamedTo: live ? { source: live.source, skillId: live.skillId } : null,
    aliases,
    forks: forkRows.map((r) => ({
      source: r.source,
      skillId: r.skillId,
      installs: r.installs,
    })),
    popularNamesake,
  };
}

/**
 * The most installed skill with this same name, when it belongs to someone else and is
 * clearly the bigger one. The page mentions it so a copy that borrowed a well-known
 * name doesn't pass for the original. It says nothing about which is genuine: installs
 * can be faked, and a fake that outranks the original gets no line.
 *
 * It returns no count, because the page is cached for a week and counts move daily.
 */
async function findPopularNamesake(
  db: Database,
  source: string,
  skillId: string,
  self: { id: number; installs: number; repoId: number | null },
): Promise<SkillRef | null> {
  // A few rather than one, in case a source was blocked and not yet taken down.
  const { results } = await db
    .prepare(
      `SELECT id, source, skill_id AS skillId, installs, github_repo_id AS repoId
       FROM skills WHERE skill_id = ?1 AND is_delisted = 0
       ORDER BY installs DESC, id DESC LIMIT 5`,
    )
    .bind(skillId)
    .all<SkillRef & { id: number; installs: number; repoId: number | null }>();
  const top = results.find((s) => !isBlockedSource(s.source));
  if (!top || top.id === self.id) return null;
  if (top.source.split("/")[0] === source.split("/")[0]) return null;
  // The same repo under another name: the rename line covers that.
  if (self.repoId !== null && self.repoId > 0 && self.repoId === top.repoId) {
    return null;
  }
  if (
    top.installs < NAMESAKE_MIN_INSTALLS ||
    top.installs < self.installs * NAMESAKE_RATIO
  ) {
    return null;
  }
  return { source: top.source, skillId: top.skillId };
}

/** Its version history, newest first. */
export async function listVersions(
  db: Database,
  source: string,
  skillId: string,
  limit: number,
): Promise<SkillVersion[]> {
  const { results } = await db
    .prepare(
      `SELECT v.id, changed_at AS changedAt, file_hash AS fileHash,
              frontmatter_version AS frontmatterVersion,
              previous_frontmatter_version AS previousFrontmatterVersion,
              description_before AS descriptionBefore,
              description_after AS descriptionAfter,
              description_changed AS descriptionChanged,
              is_baseline AS isBaseline
       FROM skill_versions v JOIN skills s ON s.id = v.skill
       WHERE source = ?1 AND skill_id = ?2
       ORDER BY changed_at DESC, v.id DESC LIMIT ?3`,
    )
    .bind(source, skillId, limit)
    .all<
      Raw<Omit<SkillVersion, "versionId" | "contentUrl">> & {
        id: number;
        fileHash: string;
      }
    >();
  return results.map((row) => ({
    versionId: String(row.id),
    changedAt: row.changedAt,
    frontmatterVersion: present(row.frontmatterVersion),
    previousFrontmatterVersion: present(row.previousFrontmatterVersion),
    descriptionBefore: present(row.descriptionBefore),
    descriptionAfter: present(row.descriptionAfter),
    descriptionChanged: row.descriptionChanged === 1,
    isBaseline: row.isBaseline === 1,
    // src/routes/api/skill-file.$hash.ts
    contentUrl: `/api/skill-file/${row.fileHash}`,
  }));
}

/** Is this file in the history of a skill whose source isn't blocked? A blocked
 *  source's files stay in R2, because a real skill can have the same one. */
export async function isFileListed(
  db: Database,
  hash: string,
): Promise<boolean> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT source FROM skill_versions v JOIN skills s ON s.id = v.skill
       WHERE file_hash = ?1`,
    )
    .bind(hash)
    .all<{ source: string }>();
  return results.some((s) => !isBlockedSource(s.source));
}

/** A source's skills, most installed first, without the delisted ones. */
export async function listSourceSkills(
  db: Database,
  source: string,
): Promise<SkillListRow[]> {
  if (isBlockedSource(source)) return [];
  const { results } = await db
    .prepare(
      `SELECT ${LIST_COLUMNS} FROM skills
       WHERE source = ?1 AND is_delisted = 0 ORDER BY installs DESC, id`,
    )
    .bind(source)
    .all<Raw<SkillListRow>>();
  return results.map(toListRow);
}

/** An org's repos, most installed first. */
export async function getOrgRepos(
  db: Database,
  org: string,
): Promise<OrgListing> {
  const { results: rows } = await db
    .prepare(
      `SELECT source, count(*) AS skillCount, sum(installs) AS totalInstalls,
              max(installs) AS topInstalls
       FROM skills
       WHERE source >= ?1 || '/' AND source < ?1 || '0'
         AND is_delisted = 0 AND is_duplicate = 0
       GROUP BY source ORDER BY totalInstalls DESC, source`,
    )
    .bind(org)
    .all<{
      source: string;
      skillCount: number;
      totalInstalls: number;
      topInstalls: number;
    }>();
  const results = rows.filter((r) => !isBlockedSource(r.source));
  const sum = (key: "skillCount" | "totalInstalls") =>
    results.reduce((total, r) => total + r[key], 0);
  return {
    repos: results.map(({ source, skillCount, totalInstalls }) => ({
      source,
      skillCount,
      totalInstalls,
      repo: source.slice(source.indexOf("/") + 1),
    })),
    totalSkillCount: sum("skillCount"),
    totalInstalls: sum("totalInstalls"),
    topInstalls: Math.max(0, ...results.map((r) => r.topInstalls)),
  };
}

/** The official publishers, by name. */
export async function listCuratedOwners(db: Database): Promise<CuratedOwner[]> {
  const { results } = await db
    .prepare(
      `SELECT owner, skill_count AS skillCount, repo_count AS repoCount
       FROM curated_owners`,
    )
    .all<CuratedOwner>();
  return results.sort((a, b) => a.owner.localeCompare(b.owner));
}

/** What each site's index lists: only the sites that publish an index. */
export async function getWellKnownIndexes(
  db: Database,
  sources: readonly string[],
): Promise<WellKnownIndexes> {
  const asked = sources.filter(
    (s) => !isGitHubSource(s) && !isBlockedSource(s),
  );
  const { results } = await db
    .prepare(
      `SELECT source, base_path AS basePath, skill_names AS skills
       FROM well_known_indexes
       WHERE base_path IS NOT NULL
         AND source IN (SELECT value FROM json_each(?1))`,
    )
    .bind(JSON.stringify(asked))
    .all<{ source: string; basePath: string; skills: string }>();
  return Object.fromEntries(
    results.map(({ source, basePath, skills }) => [
      source,
      { basePath, skills: JSON.parse(skills) as string[] },
    ]),
  );
}

/** The sitemap's rows, one whole range of sources at once. An undefined
 *  end is open: any text sorts before a blob, so the empty one is past the last. */
export async function listSitemapRows(
  db: Database,
  fromSource: string | undefined,
  toSource: string | undefined,
  minInstalls: number,
): Promise<SitemapSkillRow[]> {
  const { results } = await db
    .prepare(
      `SELECT source, skill_id AS skillId, content_updated_at AS contentUpdatedAt,
              content_fetched_at AS contentFetchedAt,
              has_content_fetch_error AS hasContentFetchError,
              coalesce(skill_md_url, '') <> '' AS hasSkillMdUrl
       FROM skills
       WHERE source >= ?1 AND source < coalesce(?2, x'') AND installs >= ?3
         AND is_delisted = 0 AND is_duplicate = 0 AND is_github_only = 0
       ORDER BY source, skill_id`,
    )
    .bind(fromSource ?? "", toSource ?? null, minInstalls)
    .all<Raw<SitemapSkillRow>>();
  return results.map((row) => ({
    source: row.source,
    skillId: row.skillId,
    contentUpdatedAt: present(row.contentUpdatedAt),
    contentFetchedAt: present(row.contentFetchedAt),
    hasContentFetchError: row.hasContentFetchError === 1,
    hasSkillMdUrl: row.hasSkillMdUrl === 1,
  }));
}

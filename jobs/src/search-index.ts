import type { WorkflowStep } from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import {
  deleteByFilter,
  ensureCollection,
  importDocuments,
  type TypesenseSkillDoc,
} from "../../shared/typesense";
import type { Env } from "./env";
import { isLive } from "./live";
import { RETRY, type Part } from "./steps";

/** A step sends four requests of 500 skills, about 250 KB each. */
export const SKILLS_PER_STEP = 2000;
const SKILLS_PER_REQUEST = 500;
/** More refused skills than this and the fault isn't in the skills. */
export const MAX_REFUSED = 100;
const RUN_KEY = "search_run";

export type SearchResult = { indexed: number; removed: number };

/** The daily sync's search part. Null when it gave up, or isn't live yet. */
export async function updateSearch(
  env: Env,
  step: WorkflowStep,
  part: Part,
): Promise<SearchResult | null> {
  if (!isLive(env)) return null;
  return part("search", () => fillIndex(env, step));
}

/**
 * Makes the search index (Typesense) match the catalog.
 *
 * Every live skill is sent with this run's start time. After that, whatever still
 * has an older time has left the catalog and is removed. A skill Typesense refused
 * has an older time too, and is left out of the removal.
 */
export async function fillIndex(
  env: Env,
  step: WorkflowStep,
): Promise<SearchResult> {
  // For a new environment, and to repair a rebuild that stopped after its drop.
  await step.do("make collection", RETRY, () => ensureCollection());
  const run = await step.do("start search", RETRY, () => startRun(env));
  let indexed = 0;
  const refused: string[] = [];
  for (let after = 0; ;) {
    const batch = await step.do(`index after ${after}`, RETRY, () =>
      indexBatch(env, after, run),
    );
    indexed += batch.indexed;
    refused.push(...batch.refused);
    if (batch.last === null) break;
    after = batch.last;
  }
  // Only the removal is unsafe then. The rest of the catalog is up to date.
  if (refused.length > MAX_REFUSED) {
    throw new Error(`Typesense refused ${refused.length} skills`);
  }
  const removed = await step.do("remove old skills", RETRY, () =>
    removeOld(env, run, refused),
  );
  return { indexed, removed };
}

/**
 * Its start time is what a run goes by. Two at once would each take the other's
 * skills for old ones and remove them, so the last to start wins and the other
 * stops.
 */
export async function startRun(env: Env): Promise<number> {
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO app_state (key, value, updated_at) VALUES (?1, ?2, ?2)
     ON CONFLICT (key) DO UPDATE SET
       value = excluded.value, updated_at = excluded.updated_at`,
  )
    .bind(RUN_KEY, now)
    .run();
  return now;
}

async function assertLatest(env: Env, run: number): Promise<void> {
  const latest = await env.DB.prepare(
    "SELECT updated_at FROM app_state WHERE key = ?1",
  )
    .bind(RUN_KEY)
    .first<number>("updated_at");
  if (latest !== run) {
    throw new NonRetryableError("A newer run is updating the search index");
  }
}

/** What `documentOf` needs of a skill. */
export const INDEXED_COLUMNS = `id, source, skill_id, name, description, installs, install_rank,
            curated_owner, is_github_only, is_duplicate, has_content_fetch_error,
            worst_audit_status, worst_audit_risk_level, copy_count, tags`;
export type IndexedRow = {
  id: number;
  source: string;
  skill_id: string;
  name: string;
  description: string | null;
  installs: number;
  install_rank: number | null;
  curated_owner: string | null;
  is_github_only: number;
  is_duplicate: number;
  has_content_fetch_error: number;
  worst_audit_status: string | null;
  worst_audit_risk_level: string | null;
  copy_count: number | null;
  tags: string | null;
};

export function documentOf(s: IndexedRow, syncedAt: number): TypesenseSkillDoc {
  const tags = s.tags ? (JSON.parse(s.tags) as string[]) : [];
  return {
    id: `${s.source}::${s.skill_id}`,
    name: s.name,
    source: s.source,
    owner: s.source.split("/")[0]!,
    skillId: s.skill_id,
    installs: s.installs,
    isOfficial: s.curated_owner !== null,
    isGitHubOnly: s.is_github_only === 1,
    isDuplicate: s.is_duplicate === 1,
    hasContentFetchError: s.has_content_fetch_error === 1,
    // Never left out: a filter skips documents without the field, so "no failed
    // audits" would hide every skill that hasn't been audited.
    worstAuditStatus: s.worst_audit_status ?? "unknown",
    syncedAt,
    ...(s.description && { description: s.description }),
    ...(s.install_rank !== null && { installRank: s.install_rank }),
    ...(s.curated_owner && { curatedOwner: s.curated_owner }),
    ...(s.worst_audit_risk_level && {
      worstAuditRiskLevel: s.worst_audit_risk_level,
    }),
    ...(s.copy_count !== null && { copyCount: s.copy_count }),
    ...(tags.length > 0 && { tags }),
  };
}

/** Sends the live skills with ids after `after`. `last` is null at the end. */
export async function indexBatch(
  env: Env,
  after: number,
  run: number,
): Promise<{ indexed: number; refused: string[]; last: number | null }> {
  const { results: rows } = await env.DB.prepare(
    `SELECT ${INDEXED_COLUMNS}
     FROM skills WHERE id > ?1 AND is_delisted = 0 ORDER BY id LIMIT ?2`,
  )
    .bind(after, SKILLS_PER_STEP)
    .all<IndexedRow>();
  let indexed = 0;
  const refused: string[] = [];
  for (let i = 0; i < rows.length; i += SKILLS_PER_REQUEST) {
    // Before each request: a late one would put this run's older time on skills the
    // newer run has sent, and that run would remove them.
    await assertLatest(env, run);
    const { imported, failedIds, errors } = await importDocuments(
      rows.slice(i, i + SKILLS_PER_REQUEST).map((r) => documentOf(r, run)),
    );
    indexed += imported;
    refused.push(...failedIds);
    if (errors.length > 0) console.error("Typesense refused skills", errors);
  }
  return {
    indexed,
    refused,
    last: rows.length < SKILLS_PER_STEP ? null : rows.at(-1)!.id,
  };
}

export async function removeOld(
  env: Env,
  run: number,
  refused: string[],
): Promise<number> {
  await assertLatest(env, run);
  // A backtick can't be escaped in a filter, so a refused skill with one in its id
  // is removed too, until Typesense takes it.
  const ids = refused.filter((id) => !id.includes("`"));
  const except =
    ids.length > 0
      ? ` && id:!=[${ids.map((id) => `\`${id}\``).join(",")}]`
      : "";
  return deleteByFilter(`syncedAt:<${run}${except}`);
}

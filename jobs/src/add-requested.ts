import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { importDocuments } from "../../shared/typesense";
import { EMBEDDINGS_PER_STEP, embedSkills } from "./embed-skills";
import type { Env } from "./env";
import { FILES_PER_STEP, fetchFromGitHub } from "./fetch-files";
import { clearListings, clearQueuedPages, isLive } from "./live";
import { documentOf, INDEXED_COLUMNS, type IndexedRow } from "./search-index";
import { inChunks, RETRY } from "./steps";
import { TAGS_PER_STEP, tagSkills } from "./tag-skills";
import { upsertSkills } from "./upsert-skills";

/** People ask for 20 at most, so this is several of them at once. The daily sync, or the
 *  next one asked for, takes the rest. */
const LIMIT = 100;

/**
 * Lists the skills people added on /add whose repo is approved. The site starts it
 * (src/server/start-listing.ts), so a skill is up in a minute or so. The daily sync
 * runs `listRequested` too, in case it couldn't be started.
 *
 * Their categories and vectors come right after, so that the page has its similar skills
 * when its author looks. If a service is down they wait for the daily sync.
 */
export class AddRequested extends WorkflowEntrypoint<Env> {
  async run(_event: WorkflowEvent<unknown>, step: WorkflowStep) {
    // Read in a step of their own: listing them takes them off the list, and a second try
    // would find nothing left to do.
    const requested = await step.do("read requested", RETRY, () =>
      readRequested(this.env),
    );
    if (requested.length === 0) return { listed: 0 };
    const ids = await step.do("list requested", RETRY, () =>
      listThese(this.env, requested),
    );
    if (ids.length === 0) return { listed: 0 };
    const none = () => {};
    // Rate limited, or no answer: they stay in the daily sync's queue.
    await inChunks(
      step,
      "files",
      ids,
      FILES_PER_STEP,
      async (chunk) => {
        const { changed, failed, unanswered } = await fetchFromGitHub(
          this.env,
          chunk,
        );
        return { changed, failed, unanswered };
      },
      none,
    ).catch((e) => console.error("Added skills wait for their files", e));
    await this.show(step, "listed", ids);

    const withFile = await step.do("list files", RETRY, () =>
      haveFiles(this.env, ids),
    );
    await Promise.all([
      inChunks(
        step,
        "vector",
        withFile,
        EMBEDDINGS_PER_STEP,
        (chunk) => embedSkills(this.env, chunk),
        none,
      ).catch((e) => console.error("Added skills wait for vectors", e)),
      inChunks(
        step,
        "category",
        withFile,
        TAGS_PER_STEP,
        (chunk) => tagSkills(this.env, chunk),
        none,
      ).catch((e) => console.error("Added skills wait for categories", e)),
    ]);
    // Again, for the categories.
    await this.show(step, "enriched", ids);
    return { listed: ids.length };
  }

  /** Puts the skills as they are now in search, and in the site's pages. */
  private async show(step: WorkflowStep, stage: string, ids: number[]) {
    if (!isLive(this.env)) return;
    await step.do(`index ${stage}`, RETRY, () => indexSkills(this.env, ids));
    await step.do(`clear pages ${stage}`, RETRY, async () => {
      await clearListings(this.env);
      return clearQueuedPages(this.env);
    });
  }
}

type Requested = {
  source: string;
  skill_id: string;
  name: string;
  file_url: string;
  is_on_skills_sh: number;
};

/**
 * Gives approved requests a row in the catalog and takes them off the list. Returns the
 * new skills, whose files have to be fetched.
 */
export async function listRequested(env: Env): Promise<number[]> {
  return listThese(env, await readRequested(env));
}

async function readRequested(env: Env): Promise<Requested[]> {
  const { results } = await env.DB.prepare(
    `SELECT q.source, q.skill_id, q.name, q.file_url,
            EXISTS (SELECT 1 FROM skills s
                    WHERE s.source = q.source AND s.skill_id = q.skill_id
                      AND s.is_delisted = 0 AND s.is_github_only = 0)
              AS is_on_skills_sh
     FROM skill_requests q JOIN requested_repos r ON r.source = q.source
     WHERE r.status = 'approved' ORDER BY q.requested_at LIMIT ?1`,
  )
    .bind(LIMIT)
    .all<Requested>();
  return results;
}

/** Safe to repeat after stopping halfway: a request goes only once its skill has its file's
 *  address, and the same requests give the same skills again. */
async function listThese(env: Env, requested: Requested[]): Promise<number[]> {
  if (requested.length === 0) return [];
  // skills.sh listed the others meanwhile, and its version of a skill has installs.
  const ours = requested.filter((r) => r.is_on_skills_sh === 0);
  await upsertSkills(
    env.DB,
    ours.map((r) => ({
      source: r.source,
      skillId: r.skill_id,
      name: r.name,
      installs: 0,
      isDuplicate: false,
    })),
    { feed: "github" },
  );
  const [updated] = await env.DB.batch<{ id: number }>([
    // The file that was reviewed. Looking for it could find another.
    env.DB.prepare(
      `UPDATE skills
       SET skill_md_url = j.value ->> 'file_url',
           needs_discovery = 0, needs_content_fetch = 1
       FROM json_each(?1) j
       WHERE skills.source = j.value ->> 'source'
         AND skills.skill_id = j.value ->> 'skill_id'
         AND skills.is_delisted = 0
       RETURNING skills.id`,
    ).bind(JSON.stringify(ours)),
    env.DB.prepare(
      `DELETE FROM skill_requests WHERE (source, skill_id) IN (
         SELECT value ->> 'source', value ->> 'skill_id' FROM json_each(?1))`,
    ).bind(JSON.stringify(requested)),
  ]);
  return updated!.results.map((r) => r.id);
}

/** The ones whose file was read. Without it there is only a name to go by. */
async function haveFiles(env: Env, ids: number[]): Promise<number[]> {
  const { results } = await env.DB.prepare(
    `SELECT id FROM skills
     WHERE id IN (SELECT value FROM json_each(?1)) AND content_hash IS NOT NULL`,
  )
    .bind(JSON.stringify(ids))
    .all<{ id: number }>();
  return results.map((r) => r.id);
}

/** Puts just these in the search index. Their time is now, so a full run that is under way
 *  doesn't take them for old ones. */
export async function indexSkills(env: Env, ids: number[]): Promise<number> {
  const { results } = await env.DB.prepare(
    `SELECT ${INDEXED_COLUMNS} FROM skills
     WHERE id IN (SELECT value FROM json_each(?1)) AND is_delisted = 0`,
  )
    .bind(JSON.stringify(ids))
    .all<IndexedRow>();
  if (results.length === 0) return 0;
  const { imported, errors } = await importDocuments(
    results.map((row) => documentOf(row, Date.now())),
  );
  if (errors.length > 0) console.error("Typesense refused skills", errors);
  return imported;
}

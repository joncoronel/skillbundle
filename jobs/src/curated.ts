import { getCurated } from "../../convex/lib/skillsApi";
import type { Env } from "./env";
import { queuePages } from "./queue-pages";
import { upsertSkills } from "./upsert-skills";

const UPSERT_BATCH = 500;

export type CuratedResult = {
  listed: number;
  /** Became official, stopped being it, or moved to another owner. */
  changed: number;
  owners: number;
  /** When they were marked seen (refresh-unseen.ts). */
  seenAt: number;
};

/**
 * The official skills: adds the ones we don't have, marks each with its owner, and
 * counts them for /official. The port of convex/curated.ts.
 *
 * Its install counts aren't used, because the list is a snapshot that can be weeks
 * old. Runs before the leaderboard is read, so that a skill seen again after this
 * is known to be on it.
 */
export async function updateCurated(env: Env): Promise<CuratedResult> {
  const { data } = await getCurated({
    oidcToken: null,
    apiKey: env.SKILLS_SH_API_KEY,
  });
  const listed = data.flatMap(({ owner, skills }) =>
    skills.map((s) => ({ owner, ...s })),
  );
  // skills.sh sends an empty list now and then. Nothing would be official.
  if (listed.length === 0) throw new Error("skills.sh sent no official skills");

  for (let i = 0; i < listed.length; i += UPSERT_BATCH) {
    await upsertSkills(
      env.DB,
      listed.slice(i, i + UPSERT_BATCH).map((s) => ({
        source: s.source,
        skillId: s.slug,
        name: s.name,
        installs: s.installs,
        isDuplicate: s.isDuplicate ?? false,
      })),
      { feed: "curated" },
    );
  }
  const seenAt = Date.now();

  const wanted = JSON.stringify(
    listed.map((s) => ({ source: s.source, id: s.slug, owner: s.owner })),
  );
  const { results: changed } = await env.DB.prepare(
    `WITH wanted AS (
       SELECT value ->> 'source' AS source, value ->> 'id' AS skill_id,
              value ->> 'owner' AS owner
       FROM json_each(?1) GROUP BY 1, 2)
     SELECT s.id, s.source, s.skill_id, w.owner
     FROM wanted w
     JOIN skills s ON s.source = w.source AND s.skill_id = w.skill_id
     WHERE s.curated_owner IS NOT w.owner
     UNION ALL
     SELECT s.id, s.source, s.skill_id, NULL
     FROM skills s
     WHERE s.curated_owner IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM wanted w
       WHERE w.source = s.source AND w.skill_id = s.skill_id)`,
  )
    .bind(wanted)
    .all<{
      id: number;
      source: string;
      skill_id: string;
      owner: string | null;
    }>();

  const owners = data
    .filter((o) => o.skills.length > 0)
    .map((o) => ({
      owner: o.owner,
      skills: o.skills.length,
      repos: new Set(o.skills.map((s) => s.source)).size,
    }));
  const ownerList = JSON.stringify(owners);
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE skills SET curated_owner = j.value ->> 'owner'
       FROM json_each(?1) j WHERE skills.id = j.value ->> 'id'`,
    ).bind(JSON.stringify(changed)),
    // The page has an "Official" badge.
    queuePages(env.DB, changed, seenAt),
    env.DB.prepare(
      `DELETE FROM curated_owners
       WHERE owner NOT IN (SELECT value ->> 'owner' FROM json_each(?1))`,
    ).bind(ownerList),
    env.DB.prepare(
      `INSERT INTO curated_owners (owner, skill_count, repo_count)
       SELECT value ->> 'owner', value ->> 'skills', value ->> 'repos'
       FROM json_each(?1) WHERE true
       ON CONFLICT (owner) DO UPDATE SET
         skill_count = excluded.skill_count, repo_count = excluded.repo_count
       WHERE skill_count <> excluded.skill_count
          OR repo_count <> excluded.repo_count`,
    ).bind(ownerList),
  ]);
  return {
    listed: listed.length,
    changed: changed.length,
    owners: owners.length,
    seenAt,
  };
}

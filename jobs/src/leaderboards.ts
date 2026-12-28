import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { listSkills, type V1Skill } from "../../convex/lib/skillsApi";
import type { Env } from "./env";
import { cleanUpMatches } from "./match-cleanup";
import { skillsAuth } from "./skills-auth";
import { RETRY } from "./steps";

const TRENDING_LIMIT = 200;
const HOT_LIMIT = 50;

/** Once an hour: the Trending and Hot lists. The port of convex/leaderboards.ts. */
export class HourlyLists extends WorkflowEntrypoint<Env> {
  async run(_event: WorkflowEvent<unknown>, step: WorkflowStep) {
    // Apart, so that one failing doesn't cost the others.
    const [matches, trending, hot] = await Promise.allSettled([
      // Here because it has to run every hour, not because it's a list.
      step.do("clean up matches", RETRY, () =>
        cleanUpMatches(this.env.DB, Date.now()),
      ),
      step.do("trending", RETRY, () => updateTrending(this.env)),
      step.do("hot", RETRY, () => updateHot(this.env)),
    ]);
    if (matches.status === "rejected") throw matches.reason;
    if (trending.status === "rejected") throw trending.reason;
    if (hot.status === "rejected") throw hot.reason;
    return {
      trending: trending.value,
      hot: hot.value,
      matches: matches.value,
    };
  }
}

/** `installs` in this list is the count of the last day or so that it is ranked by,
 *  not the lifetime one. */
export const updateTrending = (env: Env) =>
  updateList(env, "trending", TRENDING_LIMIT, (s) => ({
    trending_rank: s.rank,
    trending_installs: s.installs,
  }));

/**
 * Ranked by installs in the current hour, not by `change`: that is the difference
 * with the same hour yesterday, and often negative for the hottest skills.
 */
export const updateHot = (env: Env) =>
  updateList(env, "hot", HOT_LIMIT, (s) => ({
    hot_rank: s.rank,
    hot_change: s.change ?? 0,
    hot_installs_yesterday: s.installsYesterday ?? 0,
  }));

async function updateList(
  env: Env,
  view: "trending" | "hot",
  limit: number,
  columnsOf: (skill: V1Skill & { rank: number }) => Record<string, number>,
): Promise<{ changed: number; cleared: number }> {
  const { data } = await listSkills(await skillsAuth(env), {
    view,
    page: 0,
    perPage: limit,
  });
  // An empty answer is a fault of theirs, and would empty the tab.
  if (data.length === 0)
    throw new Error(`skills.sh sent an empty ${view} list`);
  const rows = data.map((s, i) => ({
    source: s.source,
    skill_id: s.slug,
    ...columnsOf({ ...s, rank: i + 1 }),
  }));
  const columns = Object.keys(columnsOf({ ...data[0]!, rank: 1 }));
  const list = JSON.stringify(rows);
  const [cleared, changed] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE skills SET ${columns.map((c) => `${c} = NULL`).join(", ")}
       WHERE ${view}_rank IS NOT NULL AND (source, skill_id) NOT IN (
         SELECT value ->> 'source', value ->> 'skill_id' FROM json_each(?1))`,
    ).bind(list),
    env.DB.prepare(
      `UPDATE skills
       SET ${columns.map((c) => `${c} = j.value ->> '${c}'`).join(", ")}
       FROM json_each(?1) j
       WHERE skills.source = j.value ->> 'source'
         AND skills.skill_id = j.value ->> 'skill_id'
         AND is_delisted = 0
         AND (${columns.map((c) => `${c} IS NOT j.value ->> '${c}'`).join(" OR ")})`,
    ).bind(list),
  ]);
  return { changed: changed!.meta.changes, cleared: cleared!.meta.changes };
}

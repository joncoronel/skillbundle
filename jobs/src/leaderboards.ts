import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { listSkills, type V1Skill } from "../../shared/skillsApi";
import type { Env } from "./env";
import { cleanUpMatches } from "./match-cleanup";
import { skillsAuth } from "./skills-auth";
import { RETRY } from "./steps";

/**
 * How many to ask for: the most skills.sh sends. The site shows 60 and 30, but fake
 * skills we don't list take whole stretches of both lists. On Dec 28 2026 the first 50
 * of Hot had one skill of ours, and the first 200 of Trending 124.
 */
const LIST_LIMIT = 500;

/** Once an hour: the Trending and Hot lists. */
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
  updateList(env, "trending", (s) => ({
    trending_rank: s.rank,
    trending_installs: s.installs,
  }));

/**
 * Ranked by installs in the current hour, not by `change`: that is the difference
 * with the same hour yesterday, and often negative for the hottest skills.
 */
export const updateHot = (env: Env) =>
  updateList(env, "hot", (s) => ({
    hot_rank: s.rank,
    hot_change: s.change ?? 0,
    hot_installs_yesterday: s.installsYesterday ?? 0,
  }));

type ListResult = {
  /** Skills of ours in the list. */
  listed: number;
  /** The ones skills.sh sent, ours or not. */
  sent: number;
  changed: number;
  cleared: number;
};

async function updateList(
  env: Env,
  view: "trending" | "hot",
  columnsOf: (skill: V1Skill & { rank: number }) => Record<string, number>,
): Promise<ListResult> {
  const { data } = await listSkills(await skillsAuth(env), {
    view,
    page: 0,
    perPage: LIST_LIMIT,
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
  const [cleared, changed, listed] = await env.DB.batch<{ n: number }>([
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
    env.DB.prepare(
      `SELECT count(*) AS n FROM skills WHERE ${view}_rank IS NOT NULL`,
    ),
  ]);
  return {
    listed: listed!.results[0]!.n,
    sent: data.length,
    changed: changed!.meta.changes,
    cleared: cleared!.meta.changes,
  };
}

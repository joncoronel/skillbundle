import { isBlockedSource } from "../../convex/lib/blockedSources";
import { probeSource, type ProbeResult } from "../../convex/lib/wellKnownProbe";
import type { Env } from "./env";
import { eachOf } from "./steps";

export const SITES_PER_PROBE_STEP = 20;
/** Few, because these are strangers' websites. */
const CONCURRENCY = 4;
/** A week, less some hours: the daily run isn't at the same minute every day. */
const CHECK_AFTER_MS = 6.5 * 86_400_000;

/**
 * Websites to ask for their skills index, which decides whether a site's page can
 * show an install command. The port of convex/wellKnown.ts, whose header explains
 * it. A site that didn't answer isn't recorded as checked, so it is asked again the
 * next day and not after a week.
 */
export async function listSitesToProbe(
  env: Env,
  now: number,
): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT s.source FROM skills s
     LEFT JOIN well_known_indexes w ON w.source = s.source
     WHERE s.is_delisted = 0 AND instr(s.source, '/') = 0
       AND coalesce(w.checked_at, 0) < ?1
     ORDER BY random()`,
  )
    .bind(now - CHECK_AFTER_MS)
    .all<{ source: string }>();
  // Not asked, so no request goes to a malicious site either.
  return results.map((r) => r.source).filter((s) => !isBlockedSource(s));
}

export type ProbeCounts = {
  withIndex: number;
  withoutIndex: number;
  /** What we knew about these is kept. */
  unanswered: number;
};

export async function probeSites(
  env: Env,
  sites: string[],
): Promise<ProbeCounts> {
  const answers: ProbeResult[] = [];
  let unanswered = 0;
  await eachOf(sites, CONCURRENCY, async (site) => {
    const result = await probeSource(site);
    if (result.status === "error") unanswered++;
    else answers.push(result);
  });
  await env.DB.prepare(
    `INSERT INTO well_known_indexes
       (source, base_path, index_url, skill_names, checked_at)
     SELECT value ->> 'source', value ->> 'basePath', value ->> 'indexUrl',
            value -> 'skillNames', ?2
     FROM json_each(?1) WHERE true
     ON CONFLICT (source) DO UPDATE SET
       base_path = excluded.base_path, index_url = excluded.index_url,
       skill_names = excluded.skill_names, checked_at = excluded.checked_at`,
  )
    .bind(JSON.stringify(answers), Date.now())
    .run();
  const withIndex = answers.filter((a) => a.status === "ok").length;
  return { withIndex, withoutIndex: answers.length - withIndex, unanswered };
}

/** Forgets sites whose skills are all gone. */
export async function forgetOldSites(env: Env): Promise<number> {
  const { meta } = await env.DB.prepare(
    `DELETE FROM well_known_indexes WHERE NOT EXISTS (
       SELECT 1 FROM skills s
       WHERE s.source = well_known_indexes.source AND s.is_delisted = 0)`,
  ).run();
  return meta.changes;
}

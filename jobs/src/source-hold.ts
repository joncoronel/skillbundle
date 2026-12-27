import { isBlockedSource } from "../../convex/lib/blockedSources";
import { resolveRepoIdentity } from "../../convex/lib/github";
import { isGitHubSource, isSameSource } from "../../convex/lib/source";
import { HOLD_MIN_INSTALLS, HOLD_MS } from "../../convex/lib/sourceHold";
import type { FeedSkill } from "./upsert-skills";

const DAY_MS = 86_400_000;

type Hold = {
  source: string;
  status: "held" | "approved" | "rejected" | "unchecked";
  held_at: number;
  same_day_batch: number;
};

/**
 * Splits skills we have never listed into those that may come in and those that
 * wait. Why sources are held, and what the rule misses: convex/lib/sourceHold.ts.
 *
 * Returns the writes instead of running them, so they commit with the page.
 */
export async function holdNewSources(
  db: D1Database,
  skills: FeedSkill[],
  now: number,
): Promise<{ allowed: FeedSkill[]; writes: D1PreparedStatement[] }> {
  const sources = JSON.stringify([...new Set(skills.map((s) => s.source))]);
  const [holdRows, knownRows, oldest] = await db.batch([
    db
      .prepare(
        `SELECT source, status, held_at, same_day_batch FROM held_sources
         WHERE source IN (SELECT lower(value) FROM json_each(?1))`,
      )
      .bind(sources),
    // A skill left by the old public add page doesn't count: anyone could have
    // added a small one first to carry the rest of the repo past the hold.
    db
      .prepare(
        `SELECT j.value AS source FROM json_each(?1) j
         WHERE EXISTS (SELECT 1 FROM skills s
                       WHERE s.source = j.value AND s.is_public_add = 0)`,
      )
      .bind(sources),
    db.prepare(`SELECT created_at FROM skills ORDER BY id LIMIT 1`),
  ]);

  const holds = new Map<string, Hold>(
    (holdRows.results as Hold[]).map((h) => [h.source, h]),
  );
  const known = new Set(
    (knownRows.results as { source: string }[]).map((r) => r.source),
  );
  const [firstRow] = oldest.results as { created_at: number }[];
  // While a catalog is being filled for the first time every source is new.
  const filling = !firstRow || now - firstRow.created_at < DAY_MS;

  const allowed: FeedSkill[] = [];
  const writes: D1PreparedStatement[] = [];
  for (const skill of skills) {
    const source = skill.source.toLowerCase();
    const hold = holds.get(source);
    if (hold) {
      if (
        (hold.status === "held" || hold.status === "unchecked") &&
        !hold.same_day_batch &&
        now - hold.held_at >= HOLD_MS
      ) {
        hold.status = "approved";
        writes.push(
          db
            .prepare(
              `UPDATE held_sources SET status = 'approved', decided_at = ?2
               WHERE source = ?1 AND status IN ('held', 'unchecked')`,
            )
            .bind(source, now),
        );
      }
      if (hold.status === "approved") allowed.push(skill);
      continue;
    }
    // A small site is let in: it has no account to check.
    const popular = skill.installs >= HOLD_MIN_INSTALLS;
    if (
      (!popular && !isGitHubSource(skill.source)) ||
      known.has(skill.source) ||
      filling
    ) {
      // Listed by this page, so its other skills belong to a known source.
      known.add(skill.source);
      allowed.push(skill);
      continue;
    }
    // Small ones wait for checkAccounts, right after the walk.
    const status = popular ? "held" : "unchecked";
    holds.set(source, { source, status, held_at: now, same_day_batch: 0 });
    writes.push(
      db
        .prepare(
          `INSERT INTO held_sources (source, status, held_at, skill_id, installs)
           VALUES (?1, ?5, ?2, ?3, ?4)
           ON CONFLICT (source) DO NOTHING`,
        )
        .bind(source, now, skill.skillId, skill.installs, status),
    );
    if (popular) {
      console.log(
        `Held new source ${skill.source}: first seen with ${skill.installs} installs`,
      );
    }
  }
  return { allowed, writes };
}

/** GitHub lookups a day. Far more than have ever waited at once. */
const RENAME_CHECKS = 200;

/**
 * Settles holds on repos we already have under an older name: approved if we list
 * the old one, rejected if it is blocked. The next sync lists an approved repo.
 *
 * Every waiting repo is checked each day, because the old name gets its repo id
 * from a weekly job and may not have one yet. Same-day batches are left alone:
 * only an admin lets one in.
 */
export async function settleRenamed(
  db: D1Database,
  now: number,
): Promise<number> {
  const { results: waiting } = await db
    .prepare(
      `SELECT source FROM held_sources
       WHERE status = 'held' AND same_day_batch = 0 AND held_at > ?1
       ORDER BY held_at DESC LIMIT ?2`,
    )
    .bind(now - HOLD_MS, RENAME_CHECKS)
    .all<{ source: string }>();

  let settled = 0;
  for (const { source } of waiting) {
    if (!isGitHubSource(source)) continue;
    const repo = await resolveRepoIdentity(source);
    if (repo.status === "rate_limited") break; // tomorrow's run tries again
    if (repo.status !== "ok") continue;
    const { results } = await db
      .prepare(
        `SELECT source, min(is_public_add) AS only_public FROM skills
         WHERE github_repo_id = ?1 GROUP BY source`,
      )
      .bind(repo.repoId)
      .all<{ source: string; only_public: number }>();
    const names = results.filter((r) => !isSameSource(r.source, source));
    // Old public adds don't make a source known, same as in holdNewSources.
    const status = names.some((r) => isBlockedSource(r.source))
      ? "rejected"
      : names.some((r) => r.only_public === 0)
        ? "approved"
        : null;
    if (!status) continue;
    // Only while it still waits: an admin may have decided meanwhile.
    const { meta } = await db
      .prepare(
        `UPDATE held_sources SET status = ?2, decided_at = ?3
         WHERE source = ?1 AND status = 'held'`,
      )
      .bind(source, status, now)
      .run();
    settled += meta.changes;
    console.log(`${source} is another name for ${names[0]!.source}: ${status}`);
  }
  return settled;
}

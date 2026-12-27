import { appDay } from "../../convex/lib/appDay";

const DAY_MS = 86_400_000;
/** The charts show 90 days. The rest is kept for a longer view later. */
export const KEEP_DAYS = 180;
/** One statement over the whole table could pass D1's 30-second limit. */
export const PRUNE_IDS = 10_000;

/**
 * Deletes install counts older than KEEP_DAYS, for skills with ids from `from`.
 *
 * A row stands for every day until the next one, so each skill keeps its last row
 * from before the cutoff: that is its count on the first day still shown.
 */
export async function pruneHistory(
  db: D1Database,
  from: number,
  now: number,
): Promise<{ deleted: number; next: number | null }> {
  const cutoff = appDay(now - KEEP_DAYS * DAY_MS);
  const [deleted, last] = await db.batch<{ id: number | null }>([
    db
      .prepare(
        `DELETE FROM install_history
         WHERE skill >= ?1 AND skill < ?2 AND day < ?3
           AND EXISTS (
             SELECT 1 FROM install_history n
             WHERE n.skill = install_history.skill
               AND n.day > install_history.day AND n.day <= ?3)`,
      )
      .bind(from, from + PRUNE_IDS, cutoff),
    db.prepare(`SELECT max(id) AS id FROM skills`),
  ]);
  const next = from + PRUNE_IDS;
  return {
    deleted: deleted!.meta.changes,
    next: next <= (last!.results[0]?.id ?? 0) ? next : null,
  };
}

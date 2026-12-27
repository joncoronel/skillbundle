import { skillPageTag } from "../../src/lib/cache-tags";

/** Has the site rebuild these skill pages. */
export function queuePages(
  db: D1Database,
  skills: { source: string; skill_id: string }[],
  now: number,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO pending_purges (tag, queued_at)
       SELECT value, ?2 FROM json_each(?1) WHERE true
       ON CONFLICT (tag) DO UPDATE SET queued_at = excluded.queued_at`,
    )
    .bind(
      JSON.stringify(skills.map((s) => skillPageTag(s.source, s.skill_id))),
      now,
    );
}

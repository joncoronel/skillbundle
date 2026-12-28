const HOUR_MS = 3_600_000;

/** The privacy page (src/pages/privacy/) says a repo's summary is kept for up to 24
 *  hours and a hashed visitor IP for a week. This runs hourly, and both limits leave room for a few
 *  runs that are late or fail. */
const SUMMARY_MS = 20 * HOUR_MS;
const VISITOR_MS = 6 * 24 * HOUR_MS;

/** Empties what repo matching (src/server/d1/) keeps about visitors. A counter goes by
 *  when it was made, not last used, which is safe because all of them refill in a day. */
export async function cleanUpMatches(db: D1Database, now: number) {
  const [summaries, visitors] = await db.batch([
    db
      .prepare(`DELETE FROM repo_match_cache WHERE cached_at < ?1`)
      .bind(now - SUMMARY_MS),
    db
      .prepare(`DELETE FROM rate_limits WHERE created_at < ?1`)
      .bind(now - VISITOR_MS),
  ]);
  return {
    summaries: summaries!.meta.changes,
    visitors: visitors!.meta.changes,
  };
}

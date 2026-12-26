import { HOLD_MIN_INSTALLS, HOLD_MS } from "../../convex/lib/sourceHold";
import type { FeedSkill } from "./upsert-skills";

const DAY_MS = 86_400_000;

type Hold = {
  source: string;
  status: "held" | "approved" | "rejected";
  held_at: number;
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
        `SELECT source, status, held_at FROM held_sources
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
      if (hold.status === "held" && now - hold.held_at >= HOLD_MS) {
        hold.status = "approved";
        writes.push(
          db
            .prepare(
              `UPDATE held_sources SET status = 'approved', decided_at = ?2
               WHERE source = ?1 AND status = 'held'`,
            )
            .bind(source, now),
        );
      }
      if (hold.status === "approved") allowed.push(skill);
      continue;
    }
    if (
      skill.installs < HOLD_MIN_INSTALLS ||
      known.has(skill.source) ||
      filling
    ) {
      // Listed by this page, so its other skills belong to a known source.
      known.add(skill.source);
      allowed.push(skill);
      continue;
    }
    holds.set(source, { source, status: "held", held_at: now });
    writes.push(
      db
        .prepare(
          `INSERT INTO held_sources (source, status, held_at, skill_id, installs)
           VALUES (?1, 'held', ?2, ?3, ?4)
           ON CONFLICT (source) DO NOTHING`,
        )
        .bind(source, now, skill.skillId, skill.installs),
    );
    console.log(
      `Held new source ${skill.source}: first seen with ${skill.installs} installs`,
    );
  }
  return { allowed, writes };
}

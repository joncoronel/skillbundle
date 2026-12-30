import { appDay } from "@shared/appDay";
import type {
  CompareInsights,
  LeaderboardRow,
  PopularPage,
  SkillInsights,
  SkillListRow,
  SkillRef,
} from "@/lib/catalog-types";
import { POPULAR_ROWS } from "@/lib/list-sizes";
import { LIST_COLUMNS, present, toListRow, type Raw } from "./catalog";
import type { Database } from "./database";

/** The numbers and lists the browser loads after a page has opened, from D1. */

const HISTORY_DAYS = 90;
const DAY_MS = 86_400_000;

/** A skill's count, rank, last change and history, always with all 90 days: a shorter answer would read as much
 *  and be cached apart. */
export async function getInsights(
  db: Database,
  ref: SkillRef,
  now = Date.now(),
): Promise<SkillInsights> {
  const [skill] = await readInsights(db, [ref], now);
  if (!skill)
    return {
      snapshots: [],
      installs: null,
      installRank: null,
      contentUpdatedAt: null,
    };
  const { installs, installRank, contentUpdatedAt, snapshots } = skill;
  return { installs, installRank, contentUpdatedAt, snapshots };
}

/** The same for several. A skill we don't have is there with no history, so
 *  every column gets an answer. */
export async function getCompareInsights(
  db: Database,
  refs: readonly SkillRef[],
  now = Date.now(),
): Promise<CompareInsights> {
  const found = await readInsights(db, refs, now);
  return {
    skills: refs.map(({ source, skillId }, i) => ({
      source,
      skillId,
      ...(found[i] ?? {
        name: skillId,
        installs: 0,
        installRank: null,
        contentUpdatedAt: null,
        snapshots: [],
      }),
    })),
  };
}

type Insights = SkillInsights & { name: string; installs: number };

/** In the order asked, undefined for a skill we don't have. */
async function readInsights(
  db: Database,
  refs: readonly SkillRef[],
  now: number,
): Promise<(Insights | undefined)[]> {
  const firstDay = appDay(now - HISTORY_DAYS * DAY_MS);
  // A row is there only for a day the count changed. So the count on the first day
  // is the last one from before it.
  const { results } = await db
    .prepare(
      `SELECT j.key AS i, name, installs, install_rank AS installRank,
              counted_day AS countedDay, content_updated_at AS contentUpdatedAt,
              (SELECT json_group_array(json_array(day, installs))
               FROM install_history
               WHERE skill = s.id AND day >= coalesce(
                 (SELECT max(day) FROM install_history
                  WHERE skill = s.id AND day <= ?2), '')) AS changes
       FROM json_each(?1) j CROSS JOIN skills s
         ON s.source = j.value ->> 'source' AND s.skill_id = j.value ->> 'skillId'`,
    )
    .bind(JSON.stringify(refs), firstDay)
    .all<{
      i: number;
      name: string;
      installs: number;
      installRank: number | null;
      countedDay: string | null;
      contentUpdatedAt: number | null;
      changes: string;
    }>();
  const found: (Insights | undefined)[] = refs.map(() => undefined);
  for (const { i, countedDay, changes, ...skill } of results) {
    found[i] = {
      ...skill,
      snapshots: everyDay(JSON.parse(changes), firstDay, countedDay ?? ""),
    };
  }
  return found;
}

/** Fills in the days between changes, up to the last day the skill was counted. */
function everyDay(
  changes: [day: string, installs: number][],
  firstDay: string,
  lastDay: string,
) {
  const sorted = changes.sort(([a], [b]) => (a < b ? -1 : 1));
  const days: { day: string; installs: number }[] = [];
  sorted.forEach(([from, installs], i) => {
    const next = sorted[i + 1]?.[0];
    let day = from < firstDay ? firstDay : from;
    while (next === undefined ? day <= lastDay || day === from : day < next) {
      days.push({ day, installs });
      day = new Date(Date.parse(day) + DAY_MS).toISOString().slice(0, 10);
    }
  });
  return days;
}

/** Where a page starts: after this many installs and, among equals, this id. */
export const isPopularCursor = (cursor: string) =>
  /^\d{1,15}:\d{1,15}$/.test(cursor);

export async function listPopular(
  db: Database,
  cursor: string | null,
): Promise<PopularPage> {
  const [installs, id] = cursor?.split(":").map(Number) ?? [];
  const { results } = await db
    .prepare(
      `SELECT id, ${LIST_COLUMNS} FROM skills
       WHERE is_delisted = 0 AND is_duplicate = 0
         ${cursor === null ? "" : "AND (installs, id) < (?1, ?2)"}
       ORDER BY installs DESC, id DESC LIMIT ${POPULAR_ROWS}`,
    )
    .bind(...(cursor === null ? [] : [installs, id]))
    .all<Raw<SkillListRow> & { id: number }>();
  const last = results.at(-1);
  return {
    page: results.map(toListRow),
    isDone: results.length < POPULAR_ROWS,
    continueCursor: last ? `${last.installs}:${last.id}` : "",
  };
}

/** Best first. */
export async function listLeaderboard(
  db: Database,
  board: "hot" | "trending",
  limit: number,
): Promise<LeaderboardRow[]> {
  const rank = board === "hot" ? "hot_rank" : "trending_rank";
  const { results } = await db
    .prepare(
      `SELECT ${LIST_COLUMNS}, hot_change AS hotChange,
              hot_installs_yesterday AS hotInstallsYesterday,
              trending_installs AS trendingInstalls
       FROM skills
       WHERE ${rank} > 0 AND is_delisted = 0 AND is_duplicate = 0
       ORDER BY ${rank} LIMIT ?1`,
    )
    .bind(limit)
    .all<Raw<LeaderboardRow>>();
  return results.map((row) => ({
    ...toListRow(row),
    hotChange: present(row.hotChange),
    hotInstallsYesterday: present(row.hotInstallsYesterday),
    trendingInstalls: present(row.trendingInstalls),
  }));
}

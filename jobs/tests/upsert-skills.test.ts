import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, test } from "vitest";
import { LEADERBOARD_COUP_REPOS } from "../../shared/blockedRepos";
import { HOLD_DAYS, HOLD_MIN_INSTALLS } from "../../shared/sourceHold";
import { skillPageTag } from "../../src/lib/cache-tags";
import { upsertSkills, type UpsertOptions } from "../src/upsert-skills";

const DAY = 86_400_000;
const NEW = "stranger/skills";
const KNOWN = "known/skills";

let now: number;
beforeEach(() => {
  now = Date.parse("2027-01-01T06:00:00Z");
});
const later = (days: number) => (now += days * DAY);

type Row = [source: string, skillId: string, installs: number];
const sync = (rows: Row[], options: Partial<UpsertOptions> = {}) =>
  upsertSkills(
    env.DB,
    rows.map(([source, skillId, installs], i) => ({
      source,
      skillId,
      name: skillId,
      installs,
      isDuplicate: false,
      rank: i + 1,
    })),
    { feed: "all-time", now, ...options },
  );

const all = async <T>(sql: string) =>
  (await env.DB.prepare(sql).all<T>()).results;
const listed = async () =>
  (
    await all<{ s: string }>(
      "SELECT source || '/' || skill_id AS s FROM skills ORDER BY s",
    )
  ).map((r) => r.s);
const holds = async () =>
  (
    await all<{ source: string; status: string }>(
      "SELECT source, status FROM held_sources ORDER BY source",
    )
  ).map((h) => [h.source, h.status]);
const skill = (id: string) =>
  env.DB.prepare("SELECT * FROM skills WHERE skill_id = ?")
    .bind(id)
    .first<Record<string, unknown>>();
const history = () =>
  all("SELECT day, installs FROM install_history ORDER BY skill, day");
const purges = async () =>
  (await all<{ tag: string }>("SELECT tag FROM pending_purges")).map(
    (r) => r.tag,
  );
const run = (sql: string) => env.DB.prepare(sql).run();

/**
 * The database, with `meanwhile` run right before the first batch that writes:
 * what another job or an admin does between a page's reads and its writes.
 */
function afterFirstRead(
  meanwhile: () => Promise<unknown>,
  skipReadsOf?: string,
): D1Database {
  let batches = 0;
  return {
    prepare: (sql: string) => env.DB.prepare(sql),
    batch: async (statements: D1PreparedStatement[]) => {
      // The hold check reads in a batch of its own, before the writes.
      if (batches++ === (skipReadsOf ? 1 : 0)) await meanwhile();
      return env.DB.batch(statements);
    },
  } as unknown as D1Database;
}

/** A catalog that has been running long enough for "new" to mean something. */
async function established() {
  await sync([[KNOWN, "a", 5000]]);
  await run("DELETE FROM pending_purges");
  later(2);
}

describe("daily counts", () => {
  test("history gets a row only on days the count changed", async () => {
    await established(); // Dec 31, 5000
    await sync([[KNOWN, "a", 5000]]);
    later(1);
    await sync([[KNOWN, "a", 5100]]);
    later(1);
    await sync([[KNOWN, "a", 5100]]);
    // 06:00 UTC is still the day before in Los Angeles.
    expect(await history()).toEqual([
      { day: "2026-12-31", installs: 5000 },
      { day: "2027-01-03", installs: 5100 },
    ]);
  });

  test("an unchanged skill costs one written row", async () => {
    await established();
    expect(await sync([[KNOWN, "a", 5000]])).toEqual({
      pagesQueued: 0,
      rowsWritten: 1,
    });
    expect(await skill("a")).toMatchObject({ last_seen_at: now });
  });

  test("a changed count costs the row, its index entry and one history row", async () => {
    await established();
    const { pagesQueued, rowsWritten } = await sync([[KNOWN, "a", 5001]]);
    expect(rowsWritten).toBeLessThanOrEqual(4);
    // The page loads counts separately, so it isn't cleared for one.
    expect(pagesQueued).toBe(0);
  });

  test("running a page again changes nothing", async () => {
    await established();
    const page: Row[] = [
      [KNOWN, "a", 6000],
      [KNOWN, "b", 10],
    ];
    await sync(page);
    const before = [await all("SELECT * FROM skills"), await history()];
    await sync(page);
    expect([await all("SELECT * FROM skills"), await history()]).toEqual(
      before,
    );
  });

  test("the curated feed never overwrites a count or records history", async () => {
    await established();
    const curated = { feed: "curated" } as const;
    await sync(
      [
        [KNOWN, "a", 1],
        [KNOWN, "b", 40],
      ],
      curated,
    );
    expect(await skill("a")).toMatchObject({ installs: 5000 });
    expect(await skill("b")).toMatchObject({ installs: 40, origin: "curated" });
    expect(await history()).toHaveLength(1);
    // The leaderboard picks it up later at the same count: history starts then.
    later(1);
    await sync([[KNOWN, "b", 40]]);
    expect(await history()).toHaveLength(2);
  });

  test("the curated feed doesn't undo a count written while it was working", async () => {
    await established();
    // The daily sync commits between the curated page's read and its write.
    const db = afterFirstRead(() => sync([[KNOWN, "a", 7000]]));
    await upsertSkills(
      db,
      [
        {
          source: KNOWN,
          skillId: "a",
          name: "renamed",
          installs: 1,
          isDuplicate: false,
        },
      ],
      { feed: "curated", now },
    );
    expect(await skill("a")).toMatchObject({ name: "renamed", installs: 7000 });
  });

  test("a feed without ranks leaves the rank alone", async () => {
    await established();
    await upsertSkills(
      env.DB,
      [
        {
          source: KNOWN,
          skillId: "a",
          name: "a",
          installs: 5000,
          isDuplicate: false,
        },
      ],
      { feed: "manual", now },
    );
    expect(await skill("a")).toMatchObject({ install_rank: 1 });
  });

  test("a skill repeated within a page is written once", async () => {
    await established();
    await sync([
      [KNOWN, "b", 10],
      [KNOWN, "b", 10],
    ]);
    expect(await listed()).toEqual([`${KNOWN}/a`, `${KNOWN}/b`]);
  });
});

describe("what a row is queued for", () => {
  test("a new GitHub skill is searched for, a site's is fetched directly", async () => {
    await sync([
      [KNOWN, "repo", 5],
      ["example.com", "site", 5],
    ]);
    expect(await skill("repo")).toMatchObject({
      needs_discovery: 1,
      needs_content_fetch: 0,
      needs_repo_resolution: 1,
      needs_audit: 1,
      needs_embedding: 1,
      needs_tagging: 1,
    });
    expect(await skill("site")).toMatchObject({
      needs_discovery: 0,
      needs_content_fetch: 1,
      needs_repo_resolution: 0,
    });
    // A visit before the row existed cached a 404.
    expect(await purges()).toContain(skillPageTag(KNOWN, "repo"));
  });

  test("a delisted skill that comes back is checked again from scratch", async () => {
    await established();
    await run(
      "UPDATE skills SET is_delisted = 1, has_embedding = 1, needs_discovery = 0, needs_embedding = 0, needs_audit = 0",
    );
    // The same count, so nothing but the relisting marks it as changed.
    await sync([[KNOWN, "a", 5000]]);
    expect(await skill("a")).toMatchObject({
      is_delisted: 0,
      has_embedding: 0,
      needs_discovery: 1,
      needs_embedding: 1,
      needs_audit: 1,
    });
    expect(await purges()).toEqual([skillPageTag(KNOWN, "a")]);
  });

  test("a GitHub-only skill becomes an ordinary one when skills.sh lists it", async () => {
    await established();
    await sync([[KNOWN, "mine", 0]], { feed: "github" });
    await run("DELETE FROM pending_purges");
    expect(await skill("mine")).toMatchObject({ is_github_only: 1 });
    await sync([[KNOWN, "mine", 0]]);
    expect(await skill("mine")).toMatchObject({
      is_github_only: 0,
      origin: "github",
    });
    expect(await purges()).toEqual([skillPageTag(KNOWN, "mine")]);
  });

  test("climbing past a floor queues a vector, then categories", async () => {
    await established();
    await sync([[KNOWN, "b", 99]]);
    const cleared = "needs_embedding = 0, needs_tagging = 0";
    await run(`UPDATE skills SET ${cleared}, discovery_fail_count = 3`);
    await sync([[KNOWN, "b", 100]]);
    expect(await skill("b")).toMatchObject({
      needs_embedding: 1,
      needs_tagging: 0,
      discovery_fail_count: 0,
    });
    await run(`UPDATE skills SET ${cleared}`);
    // Past 500 its vector moves to where repo matching looks.
    await sync([[KNOWN, "b", 500]]);
    expect(await skill("b")).toMatchObject({
      needs_embedding: 1,
      needs_tagging: 1,
    });
    // Both floors at once.
    await run(`UPDATE skills SET ${cleared}, installs = 50`);
    await sync([[KNOWN, "b", 500]]);
    expect(await skill("b")).toMatchObject({
      needs_embedding: 1,
      needs_tagging: 1,
    });
    // Already above it: moving again queues nothing.
    await run(`UPDATE skills SET ${cleared}`);
    await sync([[KNOWN, "b", 501]]);
    expect(await skill("b")).toMatchObject({
      needs_embedding: 0,
      needs_tagging: 0,
    });
  });
});

test("a blocked source is neither added nor brought back", async () => {
  const [repo] = LEADERBOARD_COUP_REPOS;
  await established();
  await env.DB.prepare(
    `INSERT INTO skills (source, skill_id, name, origin, created_at, last_seen_at, is_delisted)
     VALUES (?, 'old', 'old', 'all-time', 0, 0, 1)`,
  )
    .bind(repo)
    .run();
  await sync([
    [repo, "old", 9000],
    [repo, "new", 9000],
  ]);
  expect(await skill("old")).toMatchObject({ is_delisted: 1 });
  expect(await skill("new")).toBeNull();
});

// The account and rename cases are in check-accounts.test.ts.
describe("the new-source hold", () => {
  const decide = (source: string, status: string) =>
    env.DB.prepare("UPDATE held_sources SET status = ? WHERE source = ?")
      .bind(status, source)
      .run();

  test("a new source that arrives popular is held, along with its smaller skills", async () => {
    await established();
    await sync([
      [NEW, "big", HOLD_MIN_INSTALLS],
      [NEW, "small", 3],
    ]);
    expect(await listed()).toEqual([`${KNOWN}/a`]);
    expect(await holds()).toEqual([[NEW, "held"]]);
  });

  test("small new sites, known sources and curated ones are listed as usual", async () => {
    await established();
    await sync([
      ["new.example.com", "a", HOLD_MIN_INSTALLS - 1],
      [KNOWN, "b", 90_000],
    ]);
    await sync([["official/skills", "a", 90_000]], { feed: "curated" });
    expect(await listed()).toEqual([
      `${KNOWN}/a`,
      `${KNOWN}/b`,
      "new.example.com/a",
      "official/skills/a",
    ]);
    expect(await holds()).toEqual([]);
  });

  test("a catalog being filled for the first time holds nothing", async () => {
    await sync([
      ["one/skills", "a", 9000],
      ["two/skills", "a", 8000],
    ]);
    expect(await listed()).toHaveLength(2);
  });

  test(`a hold ends by itself after ${HOLD_DAYS} days if the source is still listed`, async () => {
    await established();
    await sync([[NEW, "a", 9000]]);
    later(HOLD_DAYS - 1);
    await sync([[NEW, "a", 9000]]);
    expect(await listed()).not.toContain(`${NEW}/a`);
    later(1);
    await sync([[NEW, "a", 9000]]);
    expect(await listed()).toContain(`${NEW}/a`);
    expect(await holds()).toEqual([[NEW, "approved"]]);
  });

  test("a decision is final: approved is listed next sync, rejected never", async () => {
    await established();
    const page: Row[] = [
      ["good/skills", "a", 9000],
      ["bad/skills", "a", 9000],
    ];
    await sync(page);
    await decide("good/skills", "approved");
    await decide("bad/skills", "rejected");
    later(HOLD_DAYS + 10);
    await sync(page);
    expect(await listed()).toEqual(["good/skills/a", `${KNOWN}/a`]);
  });

  test("a source rejected while its hold is running out stays out", async () => {
    await established();
    await sync([[NEW, "a", 9000]]);
    later(HOLD_DAYS);
    // The admin's click lands after the page has read the expired hold.
    const db = afterFirstRead(() => decide(NEW, "rejected"), "held_sources");
    await upsertSkills(
      db,
      [
        {
          source: NEW,
          skillId: "a",
          name: "a",
          installs: 9000,
          isDuplicate: false,
        },
      ],
      { feed: "all-time", now },
    );
    expect(await listed()).toEqual([`${KNOWN}/a`]);
    expect(await holds()).toEqual([[NEW, "rejected"]]);
  });

  test("a small public add doesn't carry its source past the hold", async () => {
    await established();
    await sync([[NEW, "small", 3]], { feed: "manual" });
    await run("UPDATE skills SET is_public_add = 1 WHERE skill_id = 'small'");
    await sync([[NEW, "big", 9000]]);
    expect(await listed()).not.toContain(`${NEW}/big`);
    expect(await holds()).toEqual([[NEW, "held"]]);
  });

  test("a decision covers the source however it is capitalised", async () => {
    await established();
    await sync([[NEW, "a", 9000]]);
    await decide(NEW, "rejected");
    await sync([["Stranger/Skills", "a", 9000]]);
    expect(await listed()).toEqual([`${KNOWN}/a`]);
    expect(await holds()).toEqual([[NEW, "rejected"]]);
  });
});

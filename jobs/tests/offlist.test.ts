import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { LEADERBOARD_COUP_REPOS } from "../../convex/lib/blockedRepos";
import { skillPageTag } from "../../src/lib/cache-tags";
import { delistBlocked, delistUnseen } from "../src/delist";
import { KEEP_DAYS, PRUNE_IDS, pruneHistory } from "../src/prune-history";
import {
  listUnseen,
  MAX_REFRESH_PER_RUN,
  refreshBatch,
} from "../src/refresh-unseen";
import { settleRenamed } from "../src/source-hold";

const DAY = 86_400_000;
const now = Date.parse("2027-02-01T07:00:00Z");
const day = "2027-01-31";

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const all = async <T>(sql: string) =>
  (await env.DB.prepare(sql).all<T>()).results;
const run = (sql: string) => env.DB.prepare(sql).run();

/** Healthy, off the list, and unseen for 8 days unless told otherwise. */
async function add(source: string, columns: Record<string, unknown> = {}) {
  const row = {
    source,
    skill_id: "s",
    name: "s",
    installs: 100,
    origin: "all-time",
    created_at: 0,
    last_seen_at: now - 8 * DAY,
    skill_md_url: source.includes("/") ? "https://raw/SKILL.md" : null,
    ...columns,
  };
  const names = Object.keys(row);
  const { meta } = await env.DB.prepare(
    `INSERT INTO skills (${names.join()}) VALUES (${names.map(() => "?").join()})`,
  )
    .bind(...Object.values(row))
    .run();
  return meta.last_row_id;
}
const sourcesOf = async (ids: number[]) => {
  const rows = await all<{ id: number; source: string }>(
    "SELECT id, source FROM skills",
  );
  return ids.map((id) => rows.find((r) => r.id === id)?.source);
};
const live = async () =>
  (
    await all<{ source: string }>(
      "SELECT source FROM skills WHERE is_delisted = 0 ORDER BY source",
    )
  ).map((r) => r.source);

/** skills.sh, answering 777 installs unless `answer` says otherwise. */
function skillsSh(answer: (path: string) => Response | null = () => null) {
  const fetched = vi.fn(
    async (url: string) =>
      answer(new URL(url).pathname) ?? Response.json({ installs: 777 }),
  );
  vi.stubGlobal("fetch", fetched);
  return fetched;
}

describe("which skills are refreshed", () => {
  test("a week unseen, or a day with 500+ installs, oldest first", async () => {
    await add("due/week", { last_seen_at: now - 8 * DAY });
    await add("not/yet", { last_seen_at: now - 6 * DAY });
    const popular = { installs: 500 };
    await add("due/day", { ...popular, last_seen_at: now - DAY });
    await add("seen/today", { ...popular, last_seen_at: now - DAY / 2 });
    await add("due/oldest", { last_seen_at: now - 20 * DAY });
    const ids = await listUnseen(env, now);
    expect(await sourcesOf(ids)).toEqual(["due/oldest", "due/week", "due/day"]);
  });

  test("a site's skills count, though they never have a SKILL.md address", async () => {
    // The Convex job skipped them, so they would all have been delisted.
    await add("open.example.com");
    await add("broken.example.com", { has_content_fetch_error: 1 });
    expect(await sourcesOf(await listUnseen(env, now))).toEqual([
      "open.example.com",
    ]);
  });

  test("skills skills.sh can't answer for are left out", async () => {
    // GitHub capitalises the name and skills.sh lowercases it: not a rename.
    await add("cased/repo", { repo_live_name: "Cased/Repo" });
    // Its count for a renamed repo's old name is stale and far too high.
    await add("owner/old", { repo_live_name: "owner/new" });
    await add("github/only", { is_github_only: 1 });
    await add("no/file", { skill_md_url: "" });
    await add("never/found", { skill_md_url: null });
    await add("fetch/error", { has_content_fetch_error: 1 });
    await add("gave/up", { discovery_fail_count: 3 });
    await add("already/gone", { is_delisted: 1 });
    expect(await sourcesOf(await listUnseen(env, now))).toEqual(["cased/repo"]);
  });

  test("a run has a limit, and keeps the oldest", async () => {
    await run(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n
         WHERE i < ${MAX_REFRESH_PER_RUN + 1})
       INSERT INTO skills (source, skill_id, name, origin, created_at,
                           last_seen_at)
       SELECT 'example.com', i, i, 'all-time', 0, ${now - 9 * DAY} - i FROM n`,
    );
    const ids = await listUnseen(env, now);
    expect(ids).toHaveLength(MAX_REFRESH_PER_RUN);
    // The newest is the one left for tomorrow.
    expect(ids).not.toContain(1);
  });
});

describe("refreshing a batch", () => {
  const refresh = (ids: number[]) =>
    refreshBatch(env, ids, { since: now, day });

  test("records the count and marks the skill seen", async () => {
    vi.setSystemTime(now + 1000);
    skillsSh();
    const id = await add("live/repo", { is_duplicate: 1, install_rank: 9 });
    expect(await refresh([id])).toMatchObject({ refreshed: 1, gone: 0 });
    expect(await all("SELECT * FROM skills")).toMatchObject([
      {
        installs: 777,
        last_seen_at: now + 1000,
        is_duplicate: 1,
        install_rank: 9,
      },
    ]);
    expect(await all("SELECT day, installs FROM install_history")).toEqual([
      { day, installs: 777 },
    ]);
    vi.useRealTimers();
  });

  test("one that is gone stays unseen, and doesn't hold up the rest", async () => {
    skillsSh((path) =>
      path.includes("/gone/") ? new Response(null, { status: 404 }) : null,
    );
    const ids = [await add("gone/repo"), await add("live/repo")];
    expect(await refresh(ids)).toMatchObject({ refreshed: 1, gone: 1 });
    const [gone, live] = await all<{ installs: number; last_seen_at: number }>(
      "SELECT installs, last_seen_at FROM skills ORDER BY id",
    );
    expect(gone).toEqual({ installs: 100, last_seen_at: now - 8 * DAY });
    expect(live!.installs).toBe(777);
  });

  test("a repeated batch only asks for what is left", async () => {
    vi.setSystemTime(now + 1000);
    const ids = [await add("a/a"), await add("b/b")];
    skillsSh();
    await refresh([ids[0]!]);
    const fetched = skillsSh();
    await refresh(ids);
    expect(fetched).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  test("an outage fails the batch instead of passing over it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("setTimeout", (fn: () => void) => queueMicrotask(fn));
    skillsSh(() => new Response("oops", { status: 500 }));
    const ids = [];
    for (let i = 0; i < 10; i++) ids.push(await add(`down/r${i}`));
    await expect(refresh(ids)).rejects.toThrow("answered for none of 10");
  });
});

test("delisting takes a skill off every list and queue, and keeps its history", async () => {
  const id = await add("dead/repo", {
    last_seen_at: now - 31 * DAY,
    has_embedding: 1,
    needs_discovery: 1,
    needs_content_fetch: 1,
    needs_audit: 1,
    needs_embedding: 1,
    needs_tagging: 1,
    needs_repo_resolution: 1,
    trending_rank: 3,
    hot_rank: 4,
  });
  const kept = await add("quiet/repo", { last_seen_at: now - 29 * DAY });
  await env.VECTORS.upsert([
    { id: String(id), values: [1] },
    { id: String(kept), values: [1] },
  ]);
  await run(`INSERT INTO install_history VALUES (${id}, '2027-01-01', 100)`);

  expect(await delistUnseen(env, now)).toBe(1);
  expect(await delistUnseen(env, now)).toBe(0);
  expect(await live()).toEqual(["quiet/repo"]);
  expect(await all("SELECT * FROM skills WHERE is_delisted = 1")).toMatchObject(
    [
      {
        has_embedding: 0,
        needs_discovery: 0,
        needs_content_fetch: 0,
        needs_audit: 0,
        needs_embedding: 0,
        needs_tagging: 0,
        needs_repo_resolution: 0,
        trending_rank: null,
        hot_rank: null,
        installs: 100,
      },
    ],
  );
  expect(await env.VECTORS.describe()).toMatchObject({ vectorCount: 1 });
  expect(await all("SELECT * FROM install_history")).toHaveLength(1);
  expect(await all("SELECT tag FROM pending_purges")).toEqual([
    { tag: skillPageTag("dead/repo", "s") },
  ]);
});

test("a blocked source is taken down, index included, and nothing else is", async () => {
  const REPO = LEADERBOARD_COUP_REPOS[0]!;
  const SITE = "cloned-site.surge.sh";
  for (const s of [REPO, SITE, "good/skills"]) {
    await add(s, { last_seen_at: now });
    await run(
      `INSERT INTO well_known_indexes (source, skill_names, checked_at)
       VALUES ('${s}', '[]', 0)`,
    );
  }
  expect(await delistBlocked(env, now)).toBe(2);
  expect(await delistBlocked(env, now)).toBe(0);
  expect(await live()).toEqual(["good/skills"]);
  // Its id is how a new name for it is recognised. A site has none.
  expect(
    await all("SELECT source FROM skills WHERE needs_repo_resolution = 1"),
  ).toEqual([{ source: REPO }]);
  expect(await all("SELECT source FROM well_known_indexes")).toEqual([
    { source: "good/skills" },
  ]);
  expect(
    (
      await all<{ tag: string }>("SELECT tag FROM pending_purges ORDER BY tag")
    ).map((r) => r.tag),
  ).toEqual([skillPageTag(REPO, "s"), skillPageTag(SITE, "s")].sort());
});

describe("a held repo that GitHub knows under another name", () => {
  const NEW = "stranger/skills";
  const hold = (source = NEW, heldAt = now - DAY) =>
    run(`INSERT INTO held_sources (source, status, held_at, skill_id, installs)
         VALUES ('${source}', 'held', ${heldAt}, 'a', 9000)`);
  const github = (
    response = () => Response.json({ id: 7, full_name: "Stranger/Skills" }),
  ) => {
    const fetched = vi.fn<typeof fetch>(async () => response());
    vi.stubGlobal("fetch", fetched);
    return fetched;
  };
  const status = async () =>
    (await all<{ status: string }>("SELECT status FROM held_sources"))[0]
      ?.status;

  test("is let in when we list the old name", async () => {
    await hold();
    await add("old-name/skills", { github_repo_id: 7 });
    const fetched = github();
    expect(await settleRenamed(env.DB, now)).toBe(1);
    expect(await status()).toBe("approved");
    // Without the token GitHub allows 60 lookups an hour.
    expect(fetched.mock.calls[0]![1]!.headers).toMatchObject({
      Authorization: "Bearer test-token",
    });
  });

  test("is refused when the old name is blocked, even next to a good one", async () => {
    await hold();
    await add("old-name/skills", { github_repo_id: 7 });
    await add(LEADERBOARD_COUP_REPOS[0]!, { github_repo_id: 7 });
    github();
    await settleRenamed(env.DB, now);
    expect(await status()).toBe("rejected");
  });

  test("keeps waiting when only a public add listed it, or nothing did", async () => {
    await hold();
    await add("old-name/skills", { github_repo_id: 7, is_public_add: 1 });
    await add("other/repo", { github_repo_id: 8 });
    github();
    expect(await settleRenamed(env.DB, now)).toBe(0);
    expect(await status()).toBe("held");
  });

  test("is not let in as part of a same-day batch", async () => {
    await hold();
    await run("UPDATE held_sources SET same_day_batch = 1");
    await add("old-name/skills", { github_repo_id: 7 });
    const fetched = github();
    expect(await settleRenamed(env.DB, now)).toBe(0);
    expect(await status()).toBe("held");
    expect(fetched).not.toHaveBeenCalled();
  });

  test("a GitHub rate limit stops the checks until tomorrow", async () => {
    await hold();
    await hold("second/repo");
    const fetched = github(() => new Response(null, { status: 403 }));
    expect(await settleRenamed(env.DB, now)).toBe(0);
    expect(fetched).toHaveBeenCalledTimes(1);
  });
});

test("old history goes, except the count the first day shown still needs", async () => {
  // KEEP_DAYS before `now`, in Los Angeles time.
  expect(KEEP_DAYS).toBe(180);
  const id = await add("a/a");
  const far = await add("b/b", { id: PRUNE_IDS + 5 });
  for (const [skill, d] of [
    [id, "2026-01-01"],
    [id, "2026-05-01"],
    [id, "2026-09-01"],
    // Unchanged since long ago: its only row is its current count.
    [far, "2026-01-01"],
  ])
    await run(`INSERT INTO install_history VALUES (${skill}, '${d}', 1)`);

  expect(await pruneHistory(env.DB, 0, now)).toEqual({
    deleted: 1,
    next: PRUNE_IDS,
  });
  expect(await pruneHistory(env.DB, PRUNE_IDS, now)).toEqual({
    deleted: 0,
    next: null,
  });
  expect(await all("SELECT skill, day FROM install_history")).toEqual([
    { skill: id, day: "2026-05-01" },
    { skill: id, day: "2026-09-01" },
    { skill: far, day: "2026-01-01" },
  ]);
});

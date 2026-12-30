import { env } from "cloudflare:workers";
import { describe, expect, test } from "vitest";
import {
  getAudits,
  getOrgRepos,
  getSkill,
  getSkillCopies,
  getWellKnownIndexes,
  isFileListed,
  listCuratedOwners,
  listSitemapRows,
  listSourceSkills,
  listVersions,
} from "../../src/server/d1/catalog";
import {
  getCompareInsights,
  getInsights,
  isPopularCursor,
  listLeaderboard,
  listPopular,
} from "../../src/server/d1/live";
import { upsertSkills } from "../src/upsert-skills";

const BLOCKED = "evil.surge.sh";

// What the site's pages read from D1 (src/server/d1/). Here because these
// tests have a real local one.

let nextId = 1;
async function add(table: string, row: Record<string, unknown>) {
  const columns = Object.keys(row);
  await env.DB.prepare(
    `INSERT INTO ${table} (${columns.join(", ")})
     VALUES (${columns.map(() => "?").join(", ")})`,
  )
    .bind(...Object.values(row))
    .run();
}
async function addSkill(name: string, row: Record<string, unknown> = {}) {
  const at = name.lastIndexOf("/");
  const id = nextId++;
  await add("skills", {
    id,
    source: name.slice(0, at),
    skill_id: name.slice(at + 1),
    name: name.slice(at + 1),
    created_at: 1000,
    origin: "all-time",
    last_seen_at: 1000,
    ...row,
  });
  return id;
}
const names = (rows: { source: string; skillId: string }[]) =>
  rows.map((r) => `${r.source}/${r.skillId}`);

describe("a skill's page", () => {
  test("has its text, categories and flags", async () => {
    const id = await addSkill("a/b/one", {
      description: "Does one thing",
      installs: 7,
      content_updated_at: 2000,
      curated_owner: "a",
      skill_md_url: "",
      tags: '["testing","frontend"]',
      is_github_only: 1,
    });
    await add("skill_content", { skill: id, body: "# One" });
    expect(await getSkill(env.DB, "a/b", "one")).toEqual({
      source: "a/b",
      skillId: "one",
      name: "one",
      description: "Does one thing",
      installs: 7,
      createdAt: 1000,
      contentUpdatedAt: 2000,
      hasContentFetchError: false,
      isDelisted: false,
      isGitHubOnly: true,
      curatedOwner: "a",
      skillMdUrl: "",
      tags: ["testing", "frontend"],
      content: "# One",
    });
  });

  test("is there for a delisted skill, but not for an unknown one", async () => {
    await addSkill("a/b/gone", { is_delisted: 1 });
    const gone = await getSkill(env.DB, "a/b", "gone");
    expect(gone?.isDelisted).toBe(true);
    // Missing rather than null, as the components expect.
    expect(gone?.description).toBeUndefined();
    expect(gone?.content).toBeUndefined();
    expect(gone?.tags).toBeUndefined();
    expect(await getSkill(env.DB, "a/b", "never")).toBeNull();
    expect(await getSkill(env.DB, "a/b", "GONE")).toBeNull();
  });

  test("is not there for a blocked source", async () => {
    await addSkill(`${BLOCKED}/one`);
    expect(await getSkill(env.DB, BLOCKED, "one")).toBeNull();
    expect(await listSourceSkills(env.DB, BLOCKED)).toEqual([]);
  });

  test("tells no audit yet from an empty one", async () => {
    const id = await addSkill("a/b/one");
    expect(await getAudits(env.DB, "a/b", "one")).toBeNull();
    await add("skill_audits", { skill: id, audits: "[]" });
    expect(await getAudits(env.DB, "a/b", "one")).toEqual([]);
  });

  test("lists its newest changes first, up to the limit", async () => {
    const id = await addSkill("a/b/one");
    for (const [at, hash] of [
      [10, "aa"],
      [30, "cc"],
      [20, "bb"],
    ] as const) {
      await add("skill_versions", {
        skill: id,
        changed_at: at,
        file_hash: hash,
        file_bytes: 1,
        content_hash: hash,
        description_changed: 0,
        content_changed: 1,
        is_baseline: at === 10 ? 1 : 0,
      });
    }
    const all = await listVersions(env.DB, "a/b", "one", 50);
    expect(all.map((v) => [v.changedAt, v.contentUrl, v.isBaseline])).toEqual([
      [30, "/api/skill-file/cc", false],
      [20, "/api/skill-file/bb", false],
      [10, "/api/skill-file/aa", true],
    ]);
    expect(await listVersions(env.DB, "a/b", "one", 2)).toHaveLength(2);
  });
});

test("a file is handed out unless only blocked sources have it", async () => {
  const addVersion = (skill: number, file_hash: string) =>
    add("skill_versions", {
      skill,
      changed_at: 1,
      file_hash,
      file_bytes: 1,
      content_hash: file_hash,
      description_changed: 0,
      content_changed: 1,
      is_baseline: 1,
    });
  const blocked = await addSkill(`${BLOCKED}/one`);
  await addVersion(blocked, "theirs");
  await addVersion(blocked, "copied");
  await addVersion(await addSkill("a/b/gone", { is_delisted: 1 }), "copied");
  expect(await isFileListed(env.DB, "theirs")).toBe(false);
  expect(await isFileListed(env.DB, "copied")).toBe(true);
  expect(await isFileListed(env.DB, "unknown")).toBe(false);
});

describe("copies", () => {
  test("are the same repo's other names, and other repos with the file", async () => {
    const repo = { github_repo_id: 5, repo_live_name: "New/Repo" };
    await addSkill("old/repo/s", { ...repo, content_hash: "h" });
    await addSkill("new/repo/s", { ...repo, content_hash: "h", installs: 9 });
    await addSkill("older/repo/s", repo);
    await addSkill("new/repo/other", repo);
    await addSkill("gone/repo/s", { ...repo, is_delisted: 1 });
    await addSkill("fork/repo/t", { github_repo_id: 6, content_hash: "h" });
    // Not known to be another repo, so not known to be a copy.
    await addSkill("asking/repo/t", { content_hash: "h" });
    await addSkill("no/repo/t", { github_repo_id: -1, content_hash: "h" });

    const copies = await getSkillCopies(env.DB, "old/repo", "s");
    expect(copies.aliases).toEqual([
      { source: "new/repo", skillId: "s", installs: 9, isLive: true },
      { source: "older/repo", skillId: "s", installs: 0, isLive: false },
    ]);
    expect(names(copies.forks)).toEqual(["fork/repo/t"]);
    expect(copies.renamedTo).toEqual({ source: "new/repo", skillId: "s" });
    expect((await getSkillCopies(env.DB, "new/repo", "s")).renamedTo).toBe(
      null,
    );
    // Until its own repo is identified it has none.
    expect((await getSkillCopies(env.DB, "asking/repo", "t")).forks).toEqual(
      [],
    );
    // A site has no repo, ever, so it needn't wait.
    await addSkill("site.dev/t", { content_hash: "h" });
    expect(
      names((await getSkillCopies(env.DB, "site.dev", "t")).forks),
    ).toEqual(["old/repo/s", "new/repo/s", "fork/repo/t"]);
  });

  test("don't point to a new name that isn't listed", async () => {
    await addSkill("old/repo/s", {
      github_repo_id: 5,
      repo_live_name: "new/repo",
    });
    expect((await getSkillCopies(env.DB, "old/repo", "s")).renamedTo).toBe(
      null,
    );
  });

  test("mention someone else's far more popular skill of the same name", async () => {
    await addSkill("big/repo/s", { installs: 4000, github_repo_id: 1 });
    await addSkill("small/repo/s", { installs: 2000, github_repo_id: 2 });
    await addSkill("close/repo/s", { installs: 2001 });
    await addSkill("big/other/s", { installs: 1 });
    await addSkill("renamed/repo/s", { installs: 1, github_repo_id: 1 });
    await addSkill("official/repo/s", { installs: 1, curated_owner: "x" });
    await addSkill(`${BLOCKED}/s`, { installs: 9_000_000 });
    const namesake = async (source: string) =>
      (await getSkillCopies(env.DB, source, "s")).popularNamesake;
    expect(await namesake("small/repo")).toEqual({
      source: "big/repo",
      skillId: "s",
    });
    for (const source of [
      "big/repo",
      "close/repo",
      "big/other",
      "renamed/repo",
      "official/repo",
    ]) {
      expect(await namesake(source), source).toBeNull();
    }
    await addSkill("a/b/rare", { installs: 999 });
    await addSkill("c/d/rare", { installs: 1 });
    expect(
      (await getSkillCopies(env.DB, "c/d", "rare")).popularNamesake,
    ).toBeNull();
  });

  test("are none for a skill we don't have", async () => {
    expect(await getSkillCopies(env.DB, "a/b", "never")).toEqual({
      renamedTo: null,
      aliases: [],
      forks: [],
      popularNamesake: null,
    });
  });
});

describe("listings", () => {
  test("a source's skills, most installed first, without delisted ones", async () => {
    await addSkill("a/b/few", { installs: 1 });
    await addSkill("a/b/many", { installs: 5, is_duplicate: 1 });
    await addSkill("a/b/gone", { installs: 9, is_delisted: 1 });
    await addSkill("a/bc/other", { installs: 9 });
    expect(names(await listSourceSkills(env.DB, "a/b"))).toEqual([
      "a/b/many",
      "a/b/few",
    ]);
  });

  test("an org's repos, and only its own", async () => {
    await addSkill("a/x/1", { installs: 1 });
    await addSkill("a/y/1", { installs: 5 });
    await addSkill("a/y/2", { installs: 6 });
    await addSkill("a/y/gone", { installs: 50, is_delisted: 1 });
    await addSkill("a/y/copy", { installs: 50, is_duplicate: 1 });
    await addSkill("a-b/z/1", { installs: 70 });
    await addSkill("ab/z/1", { installs: 70 });
    await addSkill("a.dev/1", { installs: 70 });
    // Blocked, and not taken down yet.
    await addSkill("serpdownloaders/skills/x", { installs: 70 });
    expect(await getOrgRepos(env.DB, "a")).toEqual({
      repos: [
        { repo: "y", source: "a/y", skillCount: 2, totalInstalls: 11 },
        { repo: "x", source: "a/x", skillCount: 1, totalInstalls: 1 },
      ],
      totalSkillCount: 3,
      totalInstalls: 12,
      topInstalls: 6,
    });
    for (const org of ["none", "serpdownloaders"]) {
      expect((await getOrgRepos(env.DB, org)).repos, org).toEqual([]);
    }
  });

  test("official owners by name", async () => {
    for (const owner of ["vercel", "Apple", "github"]) {
      await add("curated_owners", { owner, skill_count: 2, repo_count: 1 });
    }
    expect((await listCuratedOwners(env.DB)).map((o) => o.owner)).toEqual([
      "Apple",
      "github",
      "vercel",
    ]);
  });

  test("only sites that publish an index", async () => {
    const index = { skill_names: '["s"]', checked_at: 1 };
    // "" is the site's root, which is not the same as none.
    const sites = [
      ["root.dev", ""],
      ["docs.dev", "/docs"],
      ["none.dev", null],
      // Listed before it was blocked.
      [BLOCKED, ""],
    ] as const;
    for (const [source, base_path] of sites) {
      await add("well_known_indexes", { source, base_path, ...index });
    }
    expect(
      await getWellKnownIndexes(env.DB, [
        "root.dev",
        "docs.dev",
        "none.dev",
        BLOCKED,
        "unknown.dev",
        "a/b",
      ]),
    ).toEqual({
      "root.dev": { basePath: "", skills: ["s"] },
      "docs.dev": { basePath: "/docs", skills: ["s"] },
    });
  });
});

test("the sitemap has a range of sources, without what shouldn't be found", async () => {
  await addSkill("a/a/s", {
    installs: 100,
    content_fetched_at: 5,
    skill_md_url: "https://x",
  });
  await addSkill("a/a/small", { installs: 99 });
  await addSkill("a/a/gone", { installs: 100, is_delisted: 1 });
  await addSkill("a/a/copy", { installs: 100, is_duplicate: 1 });
  await addSkill("a/a/unlisted", { installs: 100, is_github_only: 1 });
  await addSkill("m/m/s", { installs: 100, skill_md_url: "" });
  const rows = (from?: string, to?: string) =>
    listSitemapRows(env.DB, from, to, 100);
  expect(await rows(undefined, "m")).toEqual([
    {
      source: "a/a",
      skillId: "s",
      contentUpdatedAt: undefined,
      contentFetchedAt: 5,
      hasContentFetchError: false,
      hasSkillMdUrl: true,
    },
  ]);
  // The start belongs to the range and the end doesn't, so files don't overlap.
  expect(names(await rows("m/m", undefined))).toEqual(["m/m/s"]);
  expect((await rows("m/m"))[0].hasSkillMdUrl).toBe(false);
  expect(await rows("a/a", "a/a")).toEqual([]);
  expect(await rows()).toHaveLength(2);
});

describe("install counts", () => {
  // Noon in Los Angeles.
  const at = (day: string) => Date.parse(`${day}T20:00:00Z`);
  const now = at("2026-12-20");
  const history = async (
    skill: number,
    days: Record<string, number>,
  ): Promise<void> => {
    for (const [day, installs] of Object.entries(days)) {
      await add("install_history", { skill, day, installs });
    }
  };

  test("have every day between two changes, up to the last count", async () => {
    const id = await addSkill("a/b/s", {
      installs: 9,
      install_rank: 4,
      counted_day: "2026-12-20",
      content_updated_at: 1700,
    });
    await history(id, { "2026-12-15": 5, "2026-12-18": 9 });
    const ref = { source: "a/b", skillId: "s" };
    expect(await getInsights(env.DB, ref, now)).toEqual({
      installs: 9,
      installRank: 4,
      contentUpdatedAt: 1700,
      snapshots: [
        { day: "2026-12-15", installs: 5 },
        { day: "2026-12-16", installs: 5 },
        { day: "2026-12-17", installs: 5 },
        { day: "2026-12-18", installs: 9 },
        { day: "2026-12-19", installs: 9 },
        { day: "2026-12-20", installs: 9 },
      ],
    });
  });

  test("start 90 days back at the count of the last change before", async () => {
    const id = await addSkill("a/b/s", { counted_day: "2026-12-20" });
    await history(id, { "2026-01-01": 1, "2026-08-01": 2, "2026-12-20": 3 });
    const { snapshots } = await getInsights(
      env.DB,
      { source: "a/b", skillId: "s" },
      now,
    );
    expect(snapshots[0]).toEqual({ day: "2026-09-21", installs: 2 });
    expect(snapshots.at(-1)).toEqual({ day: "2026-12-20", installs: 3 });
    expect(snapshots).toHaveLength(91);
    // Each day once, over the end of daylight saving time too.
    expect(new Set(snapshots.map((s) => s.day)).size).toBe(91);
  });

  test("stop when the skill was last counted", async () => {
    const id = await addSkill("a/b/s", { counted_day: "2026-12-02" });
    await history(id, { "2026-12-01": 1 });
    const old = await addSkill("a/b/old", { counted_day: "2026-06-02" });
    await history(old, { "2026-06-01": 1 });
    const days = async (skillId: string) =>
      (
        await getInsights(env.DB, { source: "a/b", skillId }, now)
      ).snapshots.map((s) => s.day);
    expect(await days("s")).toEqual(["2026-12-01", "2026-12-02"]);
    expect(await days("old")).toEqual([]);
  });

  test("end on the sync's own day when it runs past midnight", async () => {
    const skill = {
      source: "a/b",
      skillId: "s",
      name: "s",
      installs: 5,
      isDuplicate: false,
    };
    const lastDay = async () =>
      (await getInsights(env.DB, skill, now)).snapshots.at(-1);
    // Half past midnight in Los Angeles, in a sync that began on the 18th.
    const late = Date.parse("2026-12-19T08:30:00Z");
    const allTime = { feed: "all-time", day: "2026-12-18", now: late } as const;
    await upsertSkills(env.DB, [skill], allTime);
    expect(await lastDay()).toEqual({ day: "2026-12-18", installs: 5 });
    // The same count again the next day, which writes no history.
    await upsertSkills(env.DB, [skill], {
      ...allTime,
      day: "2026-12-19",
      now: late + 86_400_000,
    });
    expect(await lastDay()).toEqual({ day: "2026-12-19", installs: 5 });
    // The official feed sees it a day later, but doesn't count it.
    await upsertSkills(env.DB, [skill], {
      feed: "curated",
      now: late + 2 * 86_400_000,
    });
    expect(await lastDay()).toEqual({ day: "2026-12-19", installs: 5 });
  });

  test("are null for a skill we don't have", async () => {
    expect(
      await getInsights(env.DB, { source: "a/b", skillId: "never" }),
    ).toEqual({
      installs: null,
      installRank: null,
      contentUpdatedAt: null,
      snapshots: [],
    });
  });

  test("compare in the order asked, with an answer for each", async () => {
    const id = await addSkill("a/b/s", {
      installs: 3,
      counted_day: "2026-12-20",
    });
    await history(id, { "2026-12-20": 3 });
    await addSkill("c/d/s", { installs: 1, install_rank: 8 });
    const refs = [
      { source: "c/d", skillId: "s" },
      { source: "x/y", skillId: "never" },
      { source: "a/b", skillId: "s" },
    ];
    expect((await getCompareInsights(env.DB, refs, now)).skills).toEqual([
      {
        ...refs[0],
        name: "s",
        installs: 1,
        installRank: 8,
        contentUpdatedAt: null,
        snapshots: [],
      },
      {
        ...refs[1],
        name: "never",
        installs: 0,
        installRank: null,
        contentUpdatedAt: null,
        snapshots: [],
      },
      {
        ...refs[2],
        name: "s",
        installs: 3,
        installRank: null,
        contentUpdatedAt: null,
        snapshots: [{ day: "2026-12-20", installs: 3 }],
      },
    ]);
  });
});

describe("lists", () => {
  test("popular skills come 30 at a time, each once", async () => {
    for (let i = 0; i < 65; i++) {
      // Many with the same count, across where a page ends.
      await addSkill(`a/b/s${i}`, { installs: i < 40 ? 7 : 100 + i });
    }
    await addSkill("a/b/gone", { installs: 999, is_delisted: 1 });
    await addSkill("a/b/copy", { installs: 999, is_duplicate: 1 });
    const seen: string[] = [];
    let cursor: string | null = null;
    const sizes: number[] = [];
    for (let isDone = false; !isDone;) {
      const page: Awaited<ReturnType<typeof listPopular>> = await listPopular(
        env.DB,
        cursor,
      );
      seen.push(...page.page.map((s) => s.skillId));
      sizes.push(page.page.length);
      ({ isDone, continueCursor: cursor } = page);
      expect(isPopularCursor(cursor)).toBe(true);
    }
    expect(sizes).toEqual([30, 30, 5]);
    expect(new Set(seen).size).toBe(65);
    expect(seen.slice(0, 2)).toEqual(["s64", "s63"]);
    expect(isPopularCursor("1:2 OR 1")).toBe(false);
  });

  test("hot and trending follow their own ranks", async () => {
    await addSkill("a/b/x", { hot_rank: 2, hot_change: 5, trending_rank: 1 });
    await addSkill("a/b/y", {
      hot_rank: 1,
      hot_change: 9,
      hot_installs_yesterday: 3,
    });
    await addSkill("a/b/gone", { hot_rank: 3, is_delisted: 1 });
    await addSkill("a/b/none");
    const hot = await listLeaderboard(env.DB, "hot", 30);
    expect(hot.map((s) => [s.skillId, s.hotChange])).toEqual([
      ["y", 9],
      ["x", 5],
    ]);
    expect(hot[0].hotInstallsYesterday).toBe(3);
    expect(hot[1].hotInstallsYesterday).toBeUndefined();
    expect(names(await listLeaderboard(env.DB, "trending", 30))).toEqual([
      "a/b/x",
    ]);
    expect(await listLeaderboard(env.DB, "hot", 1)).toHaveLength(1);
  });
});

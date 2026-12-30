import { introspectWorkflowInstance } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { skillPageTag } from "../../src/lib/cache-tags";
import { updateCurated } from "../src/curated";
import { updateHot, updateTrending } from "../src/leaderboards";
import {
  applyIdentities,
  identifyRepos,
  listReposToIdentify,
} from "../src/repo-identities";
import {
  forgetOldSites,
  listSitesToProbe,
  probeSites,
} from "../src/well-known";

const DAY = 86_400_000;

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
const web = (answer: (url: URL) => Response) => {
  const fetched = vi.fn(async (url: string) => answer(new URL(url)));
  vi.stubGlobal("fetch", fetched);
  return fetched;
};

async function add(
  source: string,
  skillId = "s",
  columns: Record<string, unknown> = {},
) {
  const row = {
    source,
    skill_id: skillId,
    name: skillId,
    installs: 100,
    origin: "all-time",
    created_at: 0,
    last_seen_at: 0,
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

describe("the hourly lists", () => {
  const list = (skills: Record<string, unknown>[]) =>
    web(() =>
      Response.json({
        data: skills.map((s) => ({ source: "a/a", installs: 1, ...s })),
        pagination: { page: 0, hasMore: false },
      }),
    );
  const trending = () =>
    all(
      `SELECT skill_id, trending_rank AS rank, trending_installs AS installs
       FROM skills WHERE trending_rank IS NOT NULL ORDER BY 2`,
    );

  test("trending keeps its order and its own counts, and drops who fell off", async () => {
    await add("a/a", "one", { trending_rank: 1, trending_installs: 90 });
    await add("a/a", "two");
    await add("a/a", "fell", { trending_rank: 2, trending_installs: 80 });
    await add("a/a", "gone", { is_delisted: 1 });
    list([
      { slug: "two", installs: 95 },
      { slug: "gone", installs: 92 },
      { slug: "unknown", installs: 91 },
      { slug: "one", installs: 90 },
    ]);
    expect(await updateTrending(env)).toEqual({
      listed: 2,
      sent: 4,
      changed: 2,
      cleared: 1,
    });
    expect(await trending()).toEqual([
      { skill_id: "two", rank: 1, installs: 95 },
      { skill_id: "one", rank: 4, installs: 90 },
    ]);
    // The lifetime count is another number.
    expect(
      await all("SELECT installs FROM skills WHERE skill_id = 'two'"),
    ).toEqual([{ installs: 100 }]);
    // Nothing moved, so nothing is written.
    expect(await updateTrending(env)).toMatchObject({ changed: 0, cleared: 0 });
  });

  test("hot keeps the order of the list, though the change can be negative", async () => {
    await add("a/a", "one");
    await add("a/a", "two");
    list([{ slug: "two", change: -5, installsYesterday: 9 }, { slug: "one" }]);
    await updateHot(env);
    expect(
      await all(
        `SELECT skill_id, hot_rank, hot_change, hot_installs_yesterday
         FROM skills ORDER BY hot_rank`,
      ),
    ).toEqual([
      {
        skill_id: "two",
        hot_rank: 1,
        hot_change: -5,
        hot_installs_yesterday: 9,
      },
      {
        skill_id: "one",
        hot_rank: 2,
        hot_change: 0,
        hot_installs_yesterday: 0,
      },
    ]);
  });

  test("a list full of skills we don't have still fills ours", async () => {
    await add("a/a", "ours");
    const sent = [
      ...Array.from({ length: 300 }, (_, i) => `fake-${i}`),
      "ours",
    ].map((slug) => ({ slug, source: "a/a", installs: 1 }));
    // Like skills.sh, it sends no more than it was asked for.
    web((url) =>
      Response.json({
        data: sent.slice(0, Number(url.searchParams.get("per_page"))),
        pagination: { page: 0, hasMore: false },
      }),
    );
    expect(await updateHot(env)).toMatchObject({ listed: 1, sent: 301 });
  });

  test("an empty answer leaves the list as it was", async () => {
    await add("a/a", "one", { trending_rank: 1, trending_installs: 90 });
    list([]);
    await expect(updateTrending(env)).rejects.toThrow("empty trending list");
    expect(await trending()).toHaveLength(1);
  });

  test("one list failing doesn't cost the other", async () => {
    await add("a/a", "one");
    web((url) =>
      url.searchParams.get("view") === "hot"
        ? new Response("", { status: 500 })
        : Response.json({
            data: [{ slug: "one", source: "a/a", installs: 7 }],
            pagination: { page: 0, hasMore: false },
          }),
    );
    await using instance = await introspectWorkflowInstance(
      env.HOURLY_LISTS,
      "h",
    );
    await instance.modify((m) => m.disableRetryDelays());
    await env.HOURLY_LISTS.create({ id: "h" });
    await instance.waitForStatus("errored");
    expect(await trending()).toHaveLength(1);
  });
});

describe("official skills", () => {
  type Listed = [owner: string, skills: [source: string, slug: string][]];
  const curated = (...owners: Listed[]) =>
    web(() =>
      Response.json({
        data: owners.map(([owner, skills]) => ({
          owner,
          skills: skills.map(([source, slug]) => ({
            source,
            slug,
            name: slug,
            installs: 5,
          })),
        })),
      }),
    );
  const official = async () =>
    Object.fromEntries(
      (
        await all<{ skill_id: string; curated_owner: string }>(
          "SELECT skill_id, curated_owner FROM skills WHERE curated_owner IS NOT NULL",
        )
      ).map((r) => [r.skill_id, r.curated_owner]),
    );

  test("ones we don't have are added, and known ones keep their count", async () => {
    await add("acme/sdk", "known", { installs: 9000, install_rank: 3 });
    curated([
      "acme",
      [
        ["acme/sdk", "known"],
        ["acme/cli", "new"],
      ],
    ]);
    expect(await updateCurated(env)).toMatchObject({
      listed: 2,
      changed: 2,
      owners: 1,
    });
    expect(await official()).toEqual({ known: "acme", new: "acme" });
    expect(
      await all(
        "SELECT skill_id, installs, origin, needs_discovery FROM skills ORDER BY id",
      ),
    ).toEqual([
      {
        skill_id: "known",
        installs: 9000,
        origin: "all-time",
        needs_discovery: 0,
      },
      { skill_id: "new", installs: 5, origin: "curated", needs_discovery: 1 },
    ]);
    expect(await all("SELECT * FROM curated_owners")).toEqual([
      { owner: "acme", skill_count: 2, repo_count: 2 },
    ]);
  });

  test("a skill or an owner that left is no longer official", async () => {
    curated(
      [
        "acme",
        [
          ["acme/a", "stays"],
          ["acme/a", "leaves"],
        ],
      ],
      ["old", [["old/a", "x"]]],
    );
    await updateCurated(env);
    await run("DELETE FROM pending_purges");
    curated(["acme", [["acme/a", "stays"]]]);
    expect(await updateCurated(env)).toMatchObject({ changed: 2 });
    expect(await official()).toEqual({ stays: "acme" });
    expect(await all("SELECT owner, skill_count FROM curated_owners")).toEqual([
      { owner: "acme", skill_count: 1 },
    ]);
    // Only the pages whose badge went.
    expect(
      (await all<{ tag: string }>("SELECT tag FROM pending_purges"))
        .map((r) => r.tag)
        .sort(),
    ).toEqual(
      [skillPageTag("acme/a", "leaves"), skillPageTag("old/a", "x")].sort(),
    );
  });

  test("an empty list changes nothing", async () => {
    curated(["acme", [["acme/a", "a"]]]);
    await updateCurated(env);
    curated();
    await expect(updateCurated(env)).rejects.toThrow("no official skills");
    expect(await official()).toEqual({ a: "acme" });
  });
});

describe("which repo is which", () => {
  const now = Date.now();
  /** GitHub, by the name asked for. */
  const github = (repos: Record<string, [id: number, name: string] | number>) =>
    web((url) => {
      const answer = repos[url.pathname.replace("/repos/", "")] ?? 404;
      return typeof answer === "number"
        ? new Response("", { status: answer })
        : Response.json({ id: answer[0], full_name: answer[1] });
    });
  const identify = (repos: string[]) => identifyRepos(env, repos, now);
  const skills = () =>
    all(
      `SELECT source, github_repo_id AS id, repo_live_name AS name,
              needs_repo_resolution AS waiting
       FROM skills ORDER BY source`,
    );
  const waiting = { needs_repo_resolution: 1 };
  const known = (repo: string, id: number, name: string, days: number) =>
    env.DB.prepare(
      "INSERT INTO repo_identities (repo, repo_id, live_name, resolved_at) VALUES (?, ?, ?, ?)",
    )
      .bind(repo, id, name, now - days * DAY)
      .run();

  test("new repos are looked up once, and known ones every two weeks", async () => {
    await add("new/repo", "a", waiting);
    await add("new/repo", "b", waiting);
    await add("known/repo", "a", waiting);
    await add("site.example", "a", waiting);
    await known("known/repo", 1, "known/repo", 13);
    await known("old/repo", 2, "old/repo", 15);
    expect((await listReposToIdentify(env, now)).sort()).toEqual([
      "new/repo",
      "old/repo",
    ]);
  });

  test("a repo's id and live name reach all its skills, known repos without asking", async () => {
    await add("new/repo", "a", waiting);
    await add("gone/repo", "a", waiting);
    await add("known/repo", "a", waiting);
    await known("known/repo", 5, "Known/Repo", 1);
    github({ "new/repo": [7, "new/renamed"] });
    expect(await identify(["new/repo", "gone/repo"])).toMatchObject({
      checked: 2,
    });
    expect(await applyIdentities(env)).toMatchObject({ identified: 3 });
    expect(await skills()).toEqual([
      { source: "gone/repo", id: -1, name: "", waiting: 0 },
      { source: "known/repo", id: 5, name: "Known/Repo", waiting: 0 },
      { source: "new/repo", id: 7, name: "new/renamed", waiting: 0 },
    ]);
    expect(await applyIdentities(env)).toEqual({ identified: 0, recounted: 0 });
  });

  test("a repo renamed after we first saw it is noticed", async () => {
    await add("old/name", "a", {
      github_repo_id: 7,
      repo_live_name: "old/name",
    });
    await known("old/name", 7, "old/name", 20);
    github({ "old/name": [7, "new/name"] });
    await identify(["old/name"]);
    await applyIdentities(env);
    expect(await skills()).toMatchObject([{ id: 7, name: "new/name" }]);
  });

  test("no answer changes nothing, and a rate limit resumes where it stopped", async () => {
    await known("a/a", 1, "a/a", 20);
    github({ "a/a": 500 });
    expect(await identify(["a/a"])).toMatchObject({
      checked: 0,
      unanswered: 1,
    });
    expect(await listReposToIdentify(env, now)).toEqual(["a/a"]);

    const repos = [
      "a/a",
      ...["b", "c", "d", "e", "f", "g"].map((r) => `${r}/r`),
    ];
    let left = 5;
    web((url) =>
      left-- > 0
        ? Response.json({ id: 1, full_name: url.pathname.slice(7) })
        : new Response("", { status: 429 }),
    );
    const cut = await identify(repos);
    expect(cut.waitSeconds).toBeGreaterThan(0);
    expect(cut.checked).toBe(5);
    const fetched = github({});
    await identify(repos);
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  test("when GitHub answers for none, the step fails", async () => {
    web(() => new Response("", { status: 401 }));
    const repos = Array.from({ length: 10 }, (_, i) => `r${i}/r`);
    await expect(identify(repos)).rejects.toThrow("none of 10");
  });

  test("copies are the same repo renamed, or the same file elsewhere", async () => {
    const repo = (id: number, hash: string | null = null) => ({
      github_repo_id: id,
      repo_live_name: "",
      content_hash: hash,
    });
    await add("old/name", "x", repo(1, "h1"));
    await add("new/name", "x", repo(1, "h1"));
    // Another skill of that repo is no copy, even with the same file.
    await add("new/name", "y", repo(1, "h1"));
    await add("fork/one", "x", repo(2, "h1"));
    await add("no/repo", "x", repo(-1, "h1"));
    await add("not/yet", "x", { content_hash: "h1" });
    await add("site.example", "x", { content_hash: "h1" });
    await add("gone/fork", "x", { ...repo(3, "h1"), is_delisted: 1 });
    await add("alone/repo", "z", repo(4, "h2"));
    await add("no/file", "z", repo(5));
    await add("no/file-too", "z", repo(6));
    // From the start, so that a wrong zero shows.
    await run("UPDATE skills SET copy_count = 50");
    await applyIdentities(env);
    const counts = await all<{ s: string; n: number }>(
      "SELECT source || '/' || skill_id AS s, copy_count AS n FROM skills WHERE is_delisted = 0",
    );
    expect(Object.fromEntries(counts.map((c) => [c.s, c.n]))).toEqual({
      "old/name/x": 2, // its new name, and the fork
      "new/name/x": 2,
      "new/name/y": 1,
      "fork/one/x": 3,
      "no/repo/x": 4,
      "not/yet/x": 0,
      "site.example/x": 4,
      "alone/repo/z": 0,
      "no/file/z": 0,
      "no/file-too/z": 0,
    });
  });
});

describe("what websites list", () => {
  const index = (...names: string[]) =>
    Response.json({ skills: names.map((name) => ({ name })) });
  const stored = () =>
    all(
      "SELECT source, base_path, skill_names FROM well_known_indexes ORDER BY source",
    );
  const old = (site: string, checkedAt = 0) =>
    env.DB.prepare(
      "INSERT INTO well_known_indexes VALUES (?, '', 'u', '[\"old\"]', ?)",
    )
      .bind(site, checkedAt)
      .run();

  test("sites are asked weekly, and never a blocked one", async () => {
    const now = Date.now();
    await add("new.example");
    await add("due.example");
    await add("recent.example");
    await add("evil.surge.sh");
    await add("gone.example", "s", { is_delisted: 1 });
    await add("some/repo");
    await old("due.example", now - 7 * DAY);
    await old("recent.example", now - 6 * DAY);
    expect((await listSitesToProbe(env, now)).sort()).toEqual([
      "due.example",
      "new.example",
    ]);
  });

  test("the first address with a list wins, and only an answer replaces an old one", async () => {
    for (const site of ["docs.example", "empty.example", "down.example"])
      await old(site);
    web((url) => {
      if (url.host === "down.example") return new Response("", { status: 503 });
      if (url.href.startsWith("https://docs.example/docs/.well-known/skills/"))
        return index("a", "b");
      return new Response("<html>", {
        status: url.host === "empty.example" ? 200 : 404,
      });
    });
    expect(
      await probeSites(env, ["docs.example", "empty.example", "down.example"]),
    ).toEqual({ withIndex: 1, withoutIndex: 1, unanswered: 1 });
    expect(await stored()).toEqual([
      { source: "docs.example", base_path: "docs", skill_names: '["a","b"]' },
      { source: "down.example", base_path: "", skill_names: '["old"]' },
      { source: "empty.example", base_path: null, skill_names: "[]" },
    ]);
    // The one that didn't answer is asked again tomorrow.
    for (const site of ["docs.example", "empty.example", "down.example"])
      await add(site);
    expect(await listSitesToProbe(env, Date.now())).toEqual(["down.example"]);
  });

  test("a site that sends far too much is not read to the end", async () => {
    let sent = 0;
    web(
      () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              sent += 500_000;
              controller.enqueue(new Uint8Array(500_000).fill(32));
            },
          }),
        ),
    );
    expect(await probeSites(env, ["huge.example"])).toMatchObject({
      withoutIndex: 1,
    });
    // Six addresses, each cut off soon after 2 MB.
    expect(sent).toBeLessThan(6 * 4_000_000);
  });

  test("a site without skills left is forgotten", async () => {
    await add("here.example");
    await add("gone.example", "s", { is_delisted: 1 });
    await old("here.example");
    await old("gone.example");
    expect(await forgetOldSites(env)).toBe(1);
    expect(await stored()).toMatchObject([{ source: "here.example" }]);
  });
});

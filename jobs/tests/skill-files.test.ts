import { introspectWorkflowInstance } from "cloudflare:test";
import { env, type WorkflowStep } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { skillPageTag } from "../../src/lib/cache-tags";
import type { SyncResult } from "../src/daily-sync";
import {
  fetchFromGitHub,
  fetchFromSkillsSh,
  listFilesToFetch,
} from "../src/fetch-files";
import { findFiles, listSourcesToSearch } from "../src/find-files";
import { markStale } from "../src/mark-stale";
import { saveFiles } from "../src/save-files";
import { updateFiles } from "../src/skill-files";
import { listRepos, sweepRepos } from "../src/sweep-repos";
import { versionFileKey } from "../../convex/lib/versionFiles";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const REPO = "owner/repo";
const SITE = "docs.example.com";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const all = async <T>(sql: string) =>
  (await env.DB.prepare(sql).all<T>()).results;
const run = (sql: string) => env.DB.prepare(sql).run();
const urlOf = (path: string, repo = REPO, branch = "main") =>
  `https://raw.githubusercontent.com/${repo}/${branch}/${path}`;

async function add(
  source: string,
  skillId: string,
  columns: Record<string, unknown> = {},
) {
  const row = {
    source,
    skill_id: skillId,
    name: skillId,
    origin: "all-time",
    created_at: 0,
    last_seen_at: 5,
    content_fetched_at: Date.now(),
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
const skill = (id: number) =>
  env.DB.prepare("SELECT * FROM skills WHERE id = ?")
    .bind(id)
    .first<Record<string, unknown>>();
const versions = () =>
  all<Record<string, unknown>>("SELECT * FROM skill_versions ORDER BY id");
const purges = async () =>
  (
    await all<{ tag: string }>("SELECT tag FROM pending_purges ORDER BY tag")
  ).map((r) => r.tag);

/** The web: a response for each address, or a 404. */
function web(answers: Record<string, () => Response>) {
  const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async (url) => answers[url]?.() ?? new Response(null, { status: 404 }),
  );
  vi.stubGlobal("fetch", fetched);
  return {
    asked: () => fetched.mock.calls.map(([url]) => url),
    calls: fetched.mock.calls,
  };
}
const treeUrl = (repo = REPO, branch = "main") =>
  `https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`;
const tree =
  (files: Record<string, string>, etag = '"e1"') =>
  () =>
    Response.json(
      {
        tree: Object.entries(files).map(([path, sha]) => ({
          path,
          sha,
          type: "blob",
        })),
        truncated: false,
      },
      { headers: { etag } },
    );
const md = (body: string, front = "description: Does things") =>
  `---\nname: x\n${front}\n---\n${body}`;

// Ported from tests/freshness-sweep.test.ts.
describe("the sweep for changed files", () => {
  const file = (path: string, sha: string | null) => ({
    skill_md_url: urlOf(path),
    github_blob_sha: sha,
  });
  const sweep = (repos = [REPO], since = Date.now()) =>
    sweepRepos(env, repos, since);

  test("only repos with a known file are looked at", async () => {
    await add("a/seen", "x", { skill_md_url: urlOf("SKILL.md", "a/seen") });
    await add("b/older", "x", { skill_md_url: urlOf("SKILL.md", "b/older") });
    await add("c/never", "x", { skill_md_url: urlOf("SKILL.md", "c/never") });
    await add("d/unknown", "x");
    await add("e/none", "x", { skill_md_url: "" });
    await add("f/gone", "x", {
      skill_md_url: urlOf("SKILL.md", "f/gone"),
      is_delisted: 1,
    });
    await add(SITE, "x");
    expect((await listRepos(env)).sort()).toEqual([
      "a/seen",
      "b/older",
      "c/never",
    ]);
  });

  test("a changed file is queued, a first hash only recorded", async () => {
    const changed = await add(REPO, "a", file("a/SKILL.md", "old"));
    const same = await add(REPO, "b", file("b/SKILL.md", "same"));
    const first = await add(REPO, "c", file("c/SKILL.md", null));
    const moved = await add(REPO, "d", file("d/SKILL.md", "old"));
    web({
      [treeUrl()]: tree({
        "a/SKILL.md": "new",
        "b/SKILL.md": "same",
        "c/SKILL.md": "first",
      }),
    });
    expect(await sweep()).toMatchObject({ swept: 1, skipped: 0, changed: 1 });
    const state = { needs_content_fetch: 0 };
    expect(await skill(changed)).toMatchObject({
      github_blob_sha: "new",
      needs_content_fetch: 1,
    });
    expect(await skill(same)).toMatchObject(state);
    expect(await skill(first)).toMatchObject({
      ...state,
      github_blob_sha: "first",
    });
    expect(await skill(moved)).toMatchObject({
      ...state,
      github_blob_sha: "old",
    });
  });

  test("the next sweep asks whether anything changed, on the branch it knows", async () => {
    await add(REPO, "a", {
      skill_md_url: urlOf("a/SKILL.md", REPO, "trunk"),
      github_blob_sha: "s",
    });
    web({ [treeUrl(REPO, "trunk")]: tree({ "a/SKILL.md": "s" }, '"tag"') });
    await sweep();
    const later = Date.now() + 1000;
    vi.setSystemTime(later);
    const { calls } = web({
      [treeUrl(REPO, "trunk")]: () => new Response(null, { status: 304 }),
    });
    expect(await sweep()).toMatchObject({ swept: 1, changed: 0 });
    expect(calls).toHaveLength(1);
    expect(calls[0]![1]!.headers).toMatchObject({ "If-None-Match": '"tag"' });
    expect(await all("SELECT * FROM repo_sweeps")).toEqual([
      { repo: REPO, branch: "trunk", etag: '"tag"', swept_at: later },
    ]);
  });

  test("a repo with a file we have no hash for is read in full", async () => {
    await add(REPO, "a", file("a/SKILL.md", "s"));
    await add(REPO, "b", file("b/SKILL.md", null));
    await run(`INSERT INTO repo_sweeps VALUES ('${REPO}', 'main', '"tag"', 1)`);
    const { calls } = web({ [treeUrl()]: tree({ "a/SKILL.md": "s" }) });
    await sweep();
    expect(calls[0]![1]!.headers).not.toHaveProperty("If-None-Match");
  });

  test("a rate limit keeps what was done, and the repeat asks only for the rest", async () => {
    const repos = ["a/a", "b/b", "c/c", "d/d", "e/e", "f/f"];
    for (const r of repos)
      await add(r, "x", {
        ...file("SKILL.md", "old"),
        skill_md_url: urlOf("SKILL.md", r),
      });
    const answers = Object.fromEntries(
      repos.map((r) => [treeUrl(r), tree({ "SKILL.md": "new" })]),
    );
    const since = Date.now();
    web({
      ...answers,
      [treeUrl("e/e")]: () => new Response(null, { status: 429 }),
    });
    const cut = await sweep(repos, since);
    expect(cut.waitSeconds).toBeGreaterThan(0);
    expect(cut.changed).toBeGreaterThanOrEqual(4);
    const { asked } = web(answers);
    const rest = await sweep(repos, since);
    expect(asked()).not.toContain(treeUrl("a/a"));
    expect(cut.changed + rest.changed).toBe(6);
  });

  test("a repo GitHub disabled is skipped, though that is a 403 too", async () => {
    await add(REPO, "a", file("a/SKILL.md", "old"));
    await add("fine/repo", "b", {
      ...file("SKILL.md", "old"),
      skill_md_url: urlOf("SKILL.md", "fine/repo"),
    });
    web({
      [treeUrl()]: () =>
        Response.json(
          { message: "Repository access blocked" },
          { status: 403, headers: { "x-ratelimit-remaining": "4000" } },
        ),
      [treeUrl("fine/repo")]: tree({ "SKILL.md": "new" }),
    });
    const result = await sweep([REPO, "fine/repo"]);
    expect(result).toMatchObject({ swept: 1, skipped: 1, changed: 1 });
    expect(result.waitSeconds).toBeUndefined();
  });

  test("a repo that is gone is skipped, and left for the timer", async () => {
    const id = await add(REPO, "a", file("a/SKILL.md", "old"));
    web({});
    expect(await sweep()).toMatchObject({ swept: 0, skipped: 1 });
    expect(await skill(id)).toMatchObject({ needs_content_fetch: 0 });
    expect(await all("SELECT * FROM repo_sweeps")).toEqual([]);
  });
});

// Ported from tests/content-refresh-tiers.test.ts and skills-chain.test.ts.
describe("files queued by age", () => {
  const flagged = async (column: string) =>
    (
      await all<{ skill_id: string }>(
        `SELECT skill_id FROM skills WHERE ${column} = 1 ORDER BY skill_id`,
      )
    ).map((r) => r.skill_id);
  const now = Date.now();
  const ago = (ms: number) => ({ content_fetched_at: now - ms });

  test("GitHub after 30 days, GitHub-only after 7, sites and failures daily", async () => {
    const git = { skill_md_url: urlOf("SKILL.md") };
    await add(REPO, "git-29", { ...git, ...ago(29 * DAY) });
    await add(REPO, "git-31", { ...git, ...ago(31 * DAY) });
    await add(REPO, "only-6", { ...git, ...ago(6 * DAY), is_github_only: 1 });
    await add(REPO, "only-8", { ...git, ...ago(8 * DAY), is_github_only: 1 });
    const failed = { ...git, has_content_fetch_error: 1 };
    await add(REPO, "failed-new", { ...failed, ...ago(5 * HOUR) });
    await add(REPO, "failed-old", { ...failed, ...ago(DAY) });
    await add(SITE, "site-new", ago(5 * HOUR));
    // A little under a day: the run isn't at the same minute every day.
    await add(SITE, "site-old", ago(23 * HOUR));
    await add(SITE, "site-gone", { ...ago(9 * DAY), is_delisted: 1 });
    expect(await markStale(env, now)).toEqual({ files: 4, searches: 0 });
    expect(await flagged("needs_content_fetch")).toEqual([
      "failed-old",
      "git-31",
      "only-8",
      "site-old",
    ]);
  });

  test("a missing file is looked for weekly, three times, GitHub-only ones always", async () => {
    const none = { skill_md_url: "", ...ago(8 * DAY) };
    await add(REPO, "again", { ...none, discovery_fail_count: 2 });
    await add(REPO, "gave-up", { ...none, discovery_fail_count: 3 });
    await add(REPO, "only", {
      ...none,
      discovery_fail_count: 9,
      is_github_only: 1,
    });
    await add(REPO, "recent", { ...none, ...ago(6 * DAY) });
    await add(SITE, "site", { ...ago(HOUR) });
    expect(await markStale(env, now)).toEqual({ files: 0, searches: 2 });
    expect(await flagged("needs_discovery")).toEqual(["again", "only"]);
  });
});

describe("finding files", () => {
  const waiting = { needs_discovery: 1 };
  const repoUrl = `https://api.github.com/repos/${REPO}`;
  const branch = () => Response.json({ default_branch: "trunk" });

  test("by folder, then by the name in the file, and the rest are marked", async () => {
    const folder = await add(REPO, "by-folder", {
      ...waiting,
      has_content_fetch_error: 1,
      discovery_fail_count: 2,
    });
    const name = await add(REPO, "by-name", waiting);
    const none = await add(REPO, "nowhere", waiting);
    const other = await add(REPO, "not-waiting", { skill_md_url: "kept" });
    web({
      [repoUrl]: branch,
      [treeUrl(REPO, "trunk")]: tree({
        "skills/by-folder/SKILL.md": "s1",
        "odd/SKILL.md": "s2",
      }),
      [urlOf("odd/SKILL.md", REPO, "trunk")]: () =>
        new Response("---\nname: by-name\n---\n"),
    });
    expect(await listSourcesToSearch(env)).toEqual([REPO]);
    expect(await findFiles(env, REPO)).toEqual({
      found: 2,
      notFound: 1,
      unanswered: 0,
    });
    expect(await skill(folder)).toMatchObject({
      skill_md_url: urlOf("skills/by-folder/SKILL.md", REPO, "trunk"),
      github_blob_sha: "s1",
      needs_discovery: 0,
      needs_content_fetch: 1,
      discovery_fail_count: 0,
      has_content_fetch_error: 0,
    });
    expect(await skill(name)).toMatchObject({
      skill_md_url: urlOf("odd/SKILL.md", REPO, "trunk"),
      github_blob_sha: "s2",
    });
    expect(await skill(none)).toMatchObject({
      skill_md_url: "",
      needs_discovery: 0,
      needs_content_fetch: 0,
      discovery_fail_count: 1,
      has_content_fetch_error: 1,
    });
    expect(await skill(other)).toMatchObject({ skill_md_url: "kept" });
    // Those whose warning came or went.
    expect(await purges()).toEqual(
      [skillPageTag(REPO, "by-folder"), skillPageTag(REPO, "nowhere")].sort(),
    );
    expect(await listSourcesToSearch(env)).toEqual([]);
  });

  test("copies of one file are read once", async () => {
    const first = await add(REPO, "by-name", waiting);
    const second = await add(REPO, "other", waiting);
    const read = (name: string) => () =>
      new Response(`---\nname: ${name}\n---`);
    const { asked } = web({
      [repoUrl]: branch,
      [treeUrl(REPO, "trunk")]: tree({
        "x/SKILL.md": "same",
        "y/SKILL.md": "same",
        "z/SKILL.md": "s2",
      }),
      [urlOf("x/SKILL.md", REPO, "trunk")]: read("by-name"),
      [urlOf("y/SKILL.md", REPO, "trunk")]: read("by-name"),
      [urlOf("z/SKILL.md", REPO, "trunk")]: read("other"),
    });
    expect(await findFiles(env, REPO)).toMatchObject({ found: 2 });
    expect(asked().filter((url) => url.endsWith("SKILL.md"))).toHaveLength(2);
    expect(await skill(first)).toMatchObject({ github_blob_sha: "same" });
    expect(await skill(second)).toMatchObject({ github_blob_sha: "s2" });
  });

  test("without a file list it tries the usual places, and keeps a known hash", async () => {
    const id = await add(REPO, "a", { ...waiting, github_blob_sha: "known" });
    web({
      [repoUrl]: branch,
      [treeUrl(REPO, "trunk")]: () => new Response(null, { status: 409 }),
      [urlOf("skills/a/SKILL.md", REPO, "trunk")]: () => new Response(null),
    });
    expect(await findFiles(env, REPO)).toMatchObject({ found: 1 });
    expect(await skill(id)).toMatchObject({
      skill_md_url: urlOf("skills/a/SKILL.md", REPO, "trunk"),
      github_blob_sha: "known",
    });
  });

  test("a rate limit leaves the skills waiting instead of recording no file", async () => {
    const id = await add(REPO, "a", waiting);
    web({
      [repoUrl]: branch,
      [treeUrl(REPO, "trunk")]: () => new Response(null, { status: 429 }),
    });
    const { waitSeconds } = await findFiles(env, REPO);
    expect(waitSeconds).toBeGreaterThan(0);
    expect(await skill(id)).toMatchObject({
      needs_discovery: 1,
      discovery_fail_count: 0,
    });
  });
});

describe("a search GitHub doesn't answer", () => {
  const repoUrl = `https://api.github.com/repos/${REPO}`;
  const branch = () => Response.json({ default_branch: "main" });
  const down = () => new Response("oops", { status: 502 });
  const answers = {
    [repoUrl]: branch,
    [treeUrl()]: tree({ "odd/SKILL.md": "s" }),
    [urlOf("odd/SKILL.md")]: () => new Response("name: a"),
  };

  test.each([
    ["the repo", repoUrl],
    ["its file list", treeUrl()],
    ["a file", urlOf("odd/SKILL.md")],
  ])("is left for tomorrow: %s", async (_, url) => {
    const id = await add(REPO, "a", { needs_discovery: 1 });
    web({
      ...answers,
      // An old copy on another branch must not be used instead.
      [treeUrl(REPO, "master")]: tree({ "a/SKILL.md": "old" }),
      [url]: down,
    });
    expect(await findFiles(env, REPO)).toMatchObject({ unanswered: 1 });
    expect(await skill(id)).toMatchObject({
      needs_discovery: 1,
      discovery_fail_count: 0,
      has_content_fetch_error: 0,
    });
    web(answers);
    expect(await findFiles(env, REPO)).toMatchObject({ found: 1 });
  });

  test("a list that was cut off is completed with the usual places", async () => {
    const listed = await add(REPO, "listed", { needs_discovery: 1 });
    const cut = await add(REPO, "cut", { needs_discovery: 1 });
    web({
      [repoUrl]: branch,
      [treeUrl()]: () =>
        Response.json({
          tree: [{ path: "x/listed/SKILL.md", sha: "s", type: "blob" }],
          truncated: true,
        }),
      [urlOf("skills/cut/SKILL.md")]: () => new Response(null),
    });
    expect(await findFiles(env, REPO)).toMatchObject({ found: 2 });
    expect(await skill(listed)).toMatchObject({
      skill_md_url: urlOf("x/listed/SKILL.md"),
    });
    expect(await skill(cut)).toMatchObject({
      skill_md_url: urlOf("skills/cut/SKILL.md"),
    });
  });
});

// Ported from tests/skill-versions.test.ts and skills-chain.test.ts.
describe("saving a file", () => {
  const save = (id: number, raw: string, now = 1000, hash?: string) =>
    saveFiles(env, [{ id, file: { raw, hash } }], now);
  const git = { skill_md_url: urlOf("SKILL.md"), needs_content_fetch: 1 };

  test("the first one is a starting point: text, history and the raw file", async () => {
    const id = await add(REPO, "a", { ...git, has_content_fetch_error: 1 });
    const raw = md("Body", 'description: "Does things"\nversion: 1.2.0');
    expect(await save(id, raw)).toEqual({
      changed: 1,
      unchanged: 0,
      failed: 0,
    });
    expect(await skill(id)).toMatchObject({
      description: "Does things",
      content_fetched_at: 1000,
      content_updated_at: 1000,
      needs_content_fetch: 0,
      has_content_fetch_error: 0,
      needs_embedding: 1,
      needs_tagging: 1,
      last_seen_at: 5,
    });
    expect(await all("SELECT * FROM skill_content")).toEqual([
      { skill: id, body: "Body" },
    ]);
    const [version] = await versions();
    expect(version).toMatchObject({
      skill: id,
      changed_at: 1000,
      frontmatter_version: "1.2.0",
      previous_content_hash: null,
      // Nothing changed: we only hadn't looked before.
      description_before: null,
      description_after: "Does things",
      description_changed: 0,
      content_changed: 1,
      is_baseline: 1,
    });
    expect(version!.content_hash).toBe(version!.file_hash);
    const stored = await env.FILES.get(
      versionFileKey(version!.file_hash as string),
    );
    expect(await stored!.text()).toBe(raw);
    expect(await purges()).toEqual([skillPageTag(REPO, "a")]);
  });

  test("a change keeps both sides, and the version before", async () => {
    const id = await add(REPO, "a", git);
    await save(id, md("One", "description: Old\nversion: 1.0.0"));
    await run("UPDATE skills SET needs_embedding = 0, needs_tagging = 0");
    await save(id, md("Two", "description: New\nversion: 1.1.0"), 2000);
    const [first, second] = await versions();
    expect(second).toMatchObject({
      previous_content_hash: first!.content_hash,
      previous_frontmatter_version: "1.0.0",
      frontmatter_version: "1.1.0",
      description_before: "Old",
      description_after: "New",
      description_changed: 1,
      content_changed: 1,
      is_baseline: 0,
    });
    expect(await skill(id)).toMatchObject({ needs_embedding: 1 });
  });

  test("a new version number is history, but not worth a new vector", async () => {
    const id = await add(REPO, "a", git);
    await save(id, md("Same", "description: Same\nversion: 1"));
    await run("UPDATE skills SET needs_embedding = 0, needs_tagging = 0");
    await save(id, md("Same", "description: Same\nversion: 2"), 2000);
    expect(await versions()).toHaveLength(2);
    expect((await versions())[1]).toMatchObject({
      description_changed: 0,
      content_changed: 0,
    });
    expect(await skill(id)).toMatchObject({
      content_updated_at: 2000,
      needs_embedding: 0,
      needs_tagging: 0,
    });
  });

  test("the same file again changes nothing but the dates", async () => {
    const id = await add(REPO, "a", git);
    await save(id, md("Same"));
    await run("DELETE FROM pending_purges");
    await run(
      "UPDATE skills SET has_content_fetch_error = 1, needs_embedding = 0",
    );
    expect(await save(id, md("Same"), 2000)).toMatchObject({ unchanged: 1 });
    expect(await skill(id)).toMatchObject({
      content_fetched_at: 2000,
      content_updated_at: 1000,
      has_content_fetch_error: 0,
      needs_embedding: 0,
      last_seen_at: 5,
    });
    expect(await versions()).toHaveLength(1);
    // Its warning went away.
    expect(await purges()).toEqual([skillPageTag(REPO, "a")]);
  });

  test("a skill that had a file before it had history did change", async () => {
    const id = await add(REPO, "a", {
      ...git,
      content_hash: "earlier",
      description: "Old",
    });
    await save(id, md("Body", "description: New"));
    expect(await versions()).toMatchObject([
      {
        is_baseline: 0,
        previous_content_hash: "earlier",
        description_before: "Old",
        description_changed: 1,
      },
    ]);
  });

  test("a file that is already the latest in the history isn't added again", async () => {
    const id = await add(SITE, "a");
    await save(id, md("Body"), 1000, "theirs");
    await run("UPDATE skills SET content_hash = NULL");
    await save(id, md("Body"), 2000, "theirs");
    expect(await versions()).toHaveLength(1);
  });

  test("a site's skill is compared by skills.sh's hash and stored by ours", async () => {
    const id = await add(SITE, "a");
    await save(id, md("Body"), 1000, "theirs");
    const [version] = await versions();
    expect(version).toMatchObject({ content_hash: "theirs" });
    expect(version!.file_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await skill(id)).toMatchObject({ content_hash: "theirs" });
  });

  test("without a new description the old one stays, unless it is a parser's leftover", async () => {
    const kept = await add(REPO, "a", { ...git, description: "Kept" });
    const broken = await add(REPO, "b", { ...git, description: "|" });
    await saveFiles(env, [
      { id: kept, file: { raw: "Just text" } },
      { id: broken, file: { raw: "Just text" } },
    ]);
    expect(await skill(kept)).toMatchObject({ description: "Kept" });
    expect(await skill(broken)).toMatchObject({ description: "" });
  });

  test("a GitHub-only skill is live as long as its file is there", async () => {
    const only = { ...git, is_github_only: 1 };
    const id = await add(REPO, "a", only);
    await save(id, md("Body"), 1000);
    expect(await skill(id)).toMatchObject({ last_seen_at: 1000 });
    await save(id, md("Body"), 2000);
    expect(await skill(id)).toMatchObject({ last_seen_at: 2000 });
    const empty = await add(REPO, "b", only);
    await save(empty, "", 3000);
    expect(await skill(empty)).toMatchObject({
      last_seen_at: 3000,
      needs_content_fetch: 0,
    });
  });

  test("a delisted skill is left alone", async () => {
    const id = await add(REPO, "a", { ...git, is_delisted: 1 });
    expect(await save(id, md("Body"))).toMatchObject({ changed: 0 });
    expect(await versions()).toEqual([]);
  });

  test("a missing file warns, and the second time it is looked for again", async () => {
    const id = await add(REPO, "a", git);
    const miss = () => saveFiles(env, [{ id, file: null }], 1000);
    await miss();
    expect(await skill(id)).toMatchObject({
      has_content_fetch_error: 1,
      content_fetch_fail_count: 1,
      needs_content_fetch: 0,
      skill_md_url: urlOf("SKILL.md"),
    });
    expect(await purges()).toEqual([skillPageTag(REPO, "a")]);
    await miss();
    expect(await skill(id)).toMatchObject({
      has_content_fetch_error: 0,
      content_fetch_fail_count: 0,
      needs_discovery: 1,
      skill_md_url: "",
    });
  });

  test("a site's skill keeps its warning, with nowhere else to look", async () => {
    const id = await add(SITE, "a");
    await saveFiles(env, [{ id, file: null }]);
    await run("DELETE FROM pending_purges");
    await saveFiles(env, [{ id, file: null }]);
    expect(await skill(id)).toMatchObject({
      has_content_fetch_error: 1,
      needs_discovery: 0,
    });
    expect(await purges()).toEqual([]);
  });

  test("a file too big for the database counts as missing", async () => {
    const id = await add(REPO, "a", git);
    expect(await save(id, "x".repeat(1_900_001))).toMatchObject({ failed: 1 });
  });

  test("copies of one file are stored with a single write", async () => {
    const ids = [await add(REPO, "a", git), await add("fork/repo", "a", git)];
    const put = vi.fn(env.FILES.put.bind(env.FILES));
    const files = new Proxy(env.FILES, {
      get: (t, k) => (k === "put" ? put : Reflect.get(t, k)),
    });
    await saveFiles(
      { ...env, FILES: files },
      ids.map((id) => ({ id, file: { raw: md("Same") } })),
    );
    expect(put).toHaveBeenCalledTimes(1);
    expect(await versions()).toHaveLength(2);
  });

  test("a huge description is cut, so two fit in a history row", async () => {
    const id = await add(REPO, "a", {
      ...git,
      content_hash: "earlier",
      description: "o".repeat(1_100_000),
    });
    await save(id, md("Body", `description: ${"n".repeat(1_100_000)}`));
    const [version] = await versions();
    expect((version!.description_before as string).length).toBe(20_000);
    expect((version!.description_after as string).length).toBe(20_000);
  });

  test("many big files fit, though together they pass D1's limit for one value", async () => {
    const fetched = [];
    for (let i = 0; i < 4; i++)
      fetched.push({
        id: await add(REPO, `big-${i}`, git),
        file: { raw: `${i}`.repeat(900_000) },
      });
    expect(await saveFiles(env, fetched)).toMatchObject({ changed: 4 });
  });
});

describe("fetching", () => {
  const git = { needs_content_fetch: 1 };
  const instantly = () =>
    vi.stubGlobal("setTimeout", (fn: () => void) => queueMicrotask(fn));

  test("GitHub's and the sites' files are listed apart", async () => {
    const a = await add(REPO, "a", { ...git, skill_md_url: urlOf("SKILL.md") });
    await add(REPO, "unfound", { ...git, skill_md_url: "" });
    await add(REPO, "gone", {
      ...git,
      skill_md_url: urlOf("SKILL.md"),
      is_delisted: 1,
    });
    const b = await add(SITE, "b", git);
    expect(await listFilesToFetch(env, "github")).toEqual([a]);
    expect(await listFilesToFetch(env, "sites")).toEqual([b]);
  });

  test("one missing file doesn't stop the others", async () => {
    instantly();
    const ids = [];
    for (const name of ["ok", "missing", "broken"])
      ids.push(
        await add(REPO, name, {
          ...git,
          skill_md_url: urlOf(`${name}/SKILL.md`),
        }),
      );
    const { asked } = web({
      [urlOf("ok/SKILL.md")]: () => new Response(md("Body")),
      [urlOf("broken/SKILL.md")]: () => new Response("", { status: 503 }),
    });
    expect(await fetchFromGitHub(env, ids)).toMatchObject({
      changed: 1,
      unchanged: 0,
      failed: 1,
      unanswered: 1,
    });
    // A 404 is an answer. A 503 is worth asking again.
    expect(asked().filter((u) => u.includes("missing"))).toHaveLength(1);
    expect(asked().filter((u) => u.includes("broken"))).toHaveLength(3);
  });

  test("a file nobody answers for keeps waiting, but not forever", async () => {
    instantly();
    const url = { ...git, skill_md_url: urlOf("SKILL.md") };
    const day = (n: number) => ({ content_fetched_at: Date.now() - n * DAY });
    const waits = await add(REPO, "a", { ...url, ...day(36) });
    const failed = await add(REPO, "b", { ...url, ...day(38) });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 500 })),
    );
    expect(await fetchFromGitHub(env, [waits, failed])).toMatchObject({
      unanswered: 1,
      failed: 1,
    });
    expect(await listFilesToFetch(env, "github")).toEqual([waits]);
    expect(await skill(waits)).toMatchObject({ has_content_fetch_error: 0 });
  });

  test("a rate limit stops the step at once and keeps the rest waiting", async () => {
    const ids = [];
    for (let i = 0; i < 12; i++)
      ids.push(
        await add(REPO, `s${i}`, {
          ...git,
          skill_md_url: urlOf(`${i}/SKILL.md`),
        }),
      );
    const fetched = vi.fn(async () => new Response("", { status: 429 }));
    vi.stubGlobal("fetch", fetched);
    const result = await fetchFromGitHub(env, ids);
    expect(result).toMatchObject({ failed: 0, unanswered: 0 });
    expect(result.waitSeconds).toBeGreaterThan(0);
    expect(fetched.mock.calls.length).toBeLessThanOrEqual(6);
    expect(await listFilesToFetch(env, "github")).toHaveLength(12);
  });

  test("a file too big to hold is not read to the end", async () => {
    const id = await add(REPO, "a", {
      ...git,
      skill_md_url: urlOf("SKILL.md"),
    });
    let sent = 0;
    const endless = () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            sent += 500_000;
            controller.enqueue(new Uint8Array(500_000));
          },
        }),
      );
    web({ [urlOf("SKILL.md")]: endless });
    expect(await fetchFromGitHub(env, [id])).toMatchObject({ failed: 1 });
    expect(sent).toBeLessThan(4_000_000);
  });

  const detail = (id: string) =>
    `https://www.skills.sh/api/v1/skills/${SITE}/${id}`;
  const folder =
    (raw: string, hash = "h1") =>
    () =>
      Response.json({
        installs: 1,
        hash,
        files: [{ path: "SKILL.md", contents: raw }],
      });

  test("a site's skill comes from skills.sh, and a rate limit keeps the rest waiting", async () => {
    const ids = [];
    for (const name of ["a", "b", "c", "d"])
      ids.push(await add(SITE, name, git));
    web({
      [detail("a")]: folder(md("A")),
      [detail("b")]: () => new Response(null, { status: 429 }),
    });
    const cut = await fetchFromSkillsSh(env, ids);
    expect(cut).toMatchObject({ changed: 1, waitSeconds: 60 });
    const { asked } = web({
      [detail("b")]: folder(md("B")),
      [detail("c")]: () =>
        Response.json({ installs: 1, hash: null, files: null }),
    });
    expect(await fetchFromSkillsSh(env, ids)).toMatchObject({
      changed: 1,
      failed: 2,
    });
    expect(asked()).not.toContain(detail("a"));
  });

  test("a refused key fails the step without failing the files", async () => {
    const id = await add(SITE, "a", git);
    web({ [detail("a")]: () => new Response("no", { status: 401 }) });
    await expect(fetchFromSkillsSh(env, [id])).rejects.toThrow("401");
    expect(await skill(id)).toMatchObject({
      needs_content_fetch: 1,
      has_content_fetch_error: 0,
    });
  });
});

test("the daily run finds, fetches and saves a new skill's file", async () => {
  const added = await add(REPO, "new", {
    needs_discovery: 1,
    last_seen_at: Date.now(),
  });
  // Last fetched so long ago that only this run keeps it from being delisted.
  const only = await add("solo/repo", "only", {
    is_github_only: 1,
    last_seen_at: Date.now() - 31 * DAY,
    content_fetched_at: Date.now() - 31 * DAY,
    skill_md_url: urlOf("SKILL.md", "solo/repo"),
  });
  // Its second failure tonight. The file has a new place in the repo.
  const moved = await add(REPO, "moved", {
    skill_md_url: urlOf("skills/moved/SKILL.md"),
    content_fetch_fail_count: 1,
    has_content_fetch_error: 1,
    content_fetched_at: Date.now() - DAY,
    last_seen_at: Date.now(),
  });
  const answers: Record<string, () => Response> = {
    [`https://api.github.com/repos/${REPO}`]: () =>
      Response.json({ default_branch: "main" }),
    [treeUrl()]: tree({
      "skills/new/SKILL.md": "s",
      "plugin/skills/moved/SKILL.md": "s2",
    }),
    [urlOf("skills/new/SKILL.md")]: () => new Response(md("New")),
    [urlOf("plugin/skills/moved/SKILL.md")]: () => new Response(md("Moved")),
    [treeUrl("solo/repo")]: tree({ "SKILL.md": "s" }),
    "https://www.skills.sh/api/v1/skills/curated": () =>
      Response.json({
        data: [
          { owner: "o", skills: [{ slug: "new", source: REPO, name: "n" }] },
        ],
      }),
    // GitHub-only and official skills get one however few installs they have.
    "https://api.voyageai.com/v1/embeddings": () =>
      Response.json({
        data: [0, 1].map((index) => ({ index, embedding: [1] })),
      }),
    [urlOf("SKILL.md", "solo/repo")]: () => new Response(md("Only")),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      new URL(url).searchParams.has("page")
        ? Response.json({ data: [], pagination: { page: 0, hasMore: false } })
        : (answers[url]?.() ?? new Response(null, { status: 404 })),
    ),
  );
  await using instance = await introspectWorkflowInstance(
    env.DAILY_SYNC,
    "files",
  );
  await instance.modify(async (m) => {
    await m.disableSleeps();
    await m.disableRetryDelays();
  });
  await env.DAILY_SYNC.create({ id: "files" });
  await instance.waitForStatus("complete");
  expect((await instance.getOutput()) as SyncResult).toMatchObject({
    files: {
      sweep: { swept: 2 },
      search: { found: 1, notFound: 0 },
      github: { changed: 2, failed: 1 },
      again: {
        search: { found: 1, notFound: 0 },
        github: { changed: 1, failed: 0 },
      },
    },
    enriched: { audits: { checked: 3 }, vectors: { embedded: 2 } },
    delisted: 0,
    failed: [],
  });
  expect(await skill(added)).toMatchObject({ description: "Does things" });
  expect(await skill(moved)).toMatchObject({
    skill_md_url: urlOf("plugin/skills/moved/SKILL.md"),
    description: "Does things",
  });
  expect(await skill(only)).toMatchObject({ is_delisted: 0 });
});

describe("the second pass over GitHub", () => {
  /** Runs the steps in place, each tried once, and lists the parts that ran. */
  const update = async () => {
    const parts: string[] = [];
    const gaveUp: string[] = [];
    const step = {
      do: (_name: string, _retry: unknown, work: () => unknown) => work(),
      sleep: async () => {},
    } as unknown as WorkflowStep;
    const files = await updateFiles(env, step, async (name, work) => {
      parts.push(name);
      try {
        return await work();
      } catch {
        gaveUp.push(name);
        return null;
      }
    });
    return { files, parts, gaveUp };
  };
  const waiting = (repo: string) =>
    add(repo, "a", { needs_discovery: 1, last_seen_at: Date.now() });

  test("is skipped when GitHub limited the first one for hours", async () => {
    await waiting(REPO);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 429 })),
    );
    const { files, parts, gaveUp } = await update();
    expect(gaveUp).toContain("find files");
    expect(parts).not.toContain("find moved files");
    expect(parts).toContain("fetch from skills.sh");
    expect(files.again).toBeNull();
  });

  test("runs when only one repo failed", async () => {
    await waiting(REPO);
    web({ [treeUrl()]: tree({ "skills/b/SKILL.md": "s" }) });
    vi.spyOn(env.DB, "batch").mockRejectedValue(new Error("Broken repo"));
    const { parts, gaveUp } = await update();
    expect(gaveUp).toContain("find files");
    expect(parts).toContain("find moved files");
  });
});

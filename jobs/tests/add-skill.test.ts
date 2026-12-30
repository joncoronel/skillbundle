import { introspectWorkflowInstance } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { MAX_PER_REQUEST } from "../../src/lib/add-skill";
import { findSkills, requestSkills } from "../../src/lib/run-add-skill";
import { handleAdmin } from "../../src/server/admin/api";
import { decideRequest, listWaiting } from "../../src/server/d1/skill-requests";
import { OTHER_REPOS } from "../../shared/blockedSources";
import { listRequested } from "../src/add-requested";
import { applyIdentities, identifyRepos } from "../src/repo-identities";
import { upsertSkills } from "../src/upsert-skills";

// Adding a skill, from the link someone pastes on /add to its row in the catalog: the
// site's half (src/lib/run-add-skill.ts) and the jobs' (src/add-requested.ts).

const LINK = "https://github.com/Some-One/Tools";
const SOURCE = "some-one/tools";
const skillMd = (name: string, description: string | null = `About ${name}`) =>
  `---\nname: ${name}\n${description === null ? "" : `description: ${description}\n`}---\n\n# ${name}\n`;

let files: Record<string, string>;
let repo: Record<string, unknown>;
let asked: string[];
const startListing = vi.fn(async () => {});
const deps = () => ({ db: env.DB, visitor: "a-visitor", startListing });

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  startListing.mockClear();
  asked = [];
  repo = {
    id: 77,
    full_name: "Some-One/Tools",
    default_branch: "main",
    description: null,
    stargazers_count: 12,
    private: false,
  };
  files = {
    "skills/deploy/SKILL.md": skillMd("deploy"),
    "skills/review/SKILL.md": skillMd("Code Review"),
    ".claude/skills/deploy/SKILL.md": skillMd("deploy", "A copy"),
    "docs/SKILL.md": skillMd("undescribed", null),
    "README.md": "# Tools",
  };
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const url = String(input);
    asked.push(url);
    const { host, pathname } = new URL(url);
    if (host === "api.github.com") {
      if (pathname.startsWith("/users/"))
        return Response.json({ created_at: "2020-05-06T00:00:00Z" });
      if (pathname.includes("/git/trees/"))
        return Response.json({
          truncated: false,
          tree: Object.keys(files).map((path) => ({ path, type: "blob" })),
        });
      return repo.gone
        ? new Response(null, { status: 404 })
        : Response.json(repo);
    }
    const path = decodeURIComponent(
      pathname.replace("/Some-One/Tools/main/", ""),
    );
    return files[path] === undefined
      ? new Response(null, { status: 404 })
      : new Response(files[path]);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const find = async (link = LINK) => {
  const answer = await findSkills(link, deps());
  if (!answer.ok) throw new Error(answer.message);
  return answer.result;
};
const refusal = async (answer: Promise<{ ok: boolean; message?: string }>) => {
  const { ok, message } = await answer;
  expect(ok).toBe(false);
  return message;
};
const ask = (...paths: string[]) =>
  requestSkills({ link: LINK, paths }, deps());
const skillRow = (skillId: string, source = SOURCE) =>
  env.DB.prepare("SELECT * FROM skills WHERE source = ?1 AND skill_id = ?2")
    .bind(source, skillId)
    .first<Record<string, unknown>>();
const list = (skillId: string, installs = 9, source = SOURCE) =>
  upsertSkills(
    env.DB,
    [{ source, skillId, name: skillId, installs, isDuplicate: false }],
    { feed: "all-time" },
  );
const admin = (decision: string, undo = false) => {
  const create = vi.fn(async () => {});
  const answer = handleAdmin(
    new Request("http://localhost/dev/api/decide-request", {
      method: "POST",
      headers: { origin: "http://localhost" },
      body: JSON.stringify({ source: SOURCE, decision, undo }),
    }),
    {
      access: { team: "", audience: "" },
      db: env.DB,
      sync: { create: vi.fn(), get: vi.fn() },
      adding: { create },
      isLocal: true,
    },
  );
  return answer.then((r) => ({ status: r.status, started: create.mock.calls }));
};

describe("reading a repo", () => {
  test("finds the skills the CLI could install, each once", async () => {
    const found = await find();
    expect(found).toMatchObject({
      source: SOURCE,
      fullName: "Some-One/Tools",
      standing: "new",
      hasMore: false,
    });
    expect(found.skills).toEqual([
      {
        skillId: "deploy",
        name: "deploy",
        description: "About deploy",
        path: "skills/deploy/SKILL.md",
        state: "new",
      },
      {
        skillId: "code-review",
        name: "Code Review",
        description: "About Code Review",
        path: "skills/review/SKILL.md",
        state: "new",
      },
    ]);
  });

  test("a link to one folder finds what is in it", async () => {
    const { skills } = await find(`${LINK}/tree/main/skills/review`);
    expect(skills.map((s) => s.skillId)).toEqual(["code-review"]);
    // A branch, or a folder that isn't there: the whole repo.
    expect((await find(`${LINK}/tree/main/nothing`)).skills).toHaveLength(2);
  });

  test("says which are listed already, whatever the repo was called", async () => {
    await list("deploy");
    await list("code-review", 9, "old/name");
    await env.DB.prepare(
      "UPDATE skills SET github_repo_id = 77 WHERE source = 'old/name'",
    ).run();
    const found = await find();
    expect(found.standing).toBe("known");
    expect(found.skills.map((s) => s.state)).toEqual(["listed", "listed"]);
    // Where their pages are.
    const listedUnder = async () =>
      (await find()).skills.map((s) => s.listedUnder);
    expect(await listedUnder()).toEqual([SOURCE, "old/name"]);
    await list("code-review");
    expect(await listedUnder()).toEqual([SOURCE, SOURCE]);
  });

  test("a folder in a link can have spaces and the like", async () => {
    files["my skills/@acme/new/SKILL.md"] = skillMd("new");
    const { skills } = await find(`${LINK}/tree/main/my%20skills/%40acme`);
    expect(skills.map((s) => s.skillId)).toEqual(["new"]);
  });

  test("refuses what isn't a public repo", async () => {
    expect(await refusal(findSkills("hello", deps()))).toContain(
      "isn’t a link",
    );
    expect(asked).toEqual([]);
    // Our token can read private repos of ours.
    repo.private = true;
    expect(await refusal(findSkills(LINK, deps()))).toContain("couldn’t read");
    expect(await refusal(ask("skills/deploy/SKILL.md"))).toContain(
      "couldn’t read",
    );
    repo.gone = true;
    expect(await refusal(findSkills(LINK, deps()))).toContain("couldn’t read");
  });

  test("refuses a blocked repo, under its new name too", async () => {
    const [blocked] = OTHER_REPOS;
    repo.full_name = blocked!;
    expect(await refusal(findSkills(LINK, deps()))).toContain("don’t list");
    repo.full_name = "Some-One/Tools";
    await env.DB.prepare(
      `INSERT INTO skills (source, skill_id, name, created_at, origin, last_seen_at,
         is_delisted, github_repo_id)
       VALUES (?1, 'x', 'x', 0, 'all-time', 0, 1, 77)`,
    )
      .bind(blocked)
      .run();
    expect(await refusal(findSkills(LINK, deps()))).toContain("don’t list");
  });
});

describe("a repo we have never seen", () => {
  test("waits for an admin, and then its skills are listed", async () => {
    expect(await ask("skills/deploy/SKILL.md")).toEqual({
      ok: true,
      result: { isKnown: false },
    });
    expect(startListing).not.toHaveBeenCalled();
    expect(await listRequested(env)).toEqual([]);
    expect(await listWaiting(env.DB)).toEqual([
      {
        source: SOURCE,
        requestedAt: expect.any(Number),
        stars: 12,
        accountCreated: "2020-05-06",
        skills: [
          {
            skillId: "deploy",
            description: "About deploy",
            fileUrl:
              "https://raw.githubusercontent.com/Some-One/Tools/main/skills/deploy/SKILL.md",
          },
        ],
      },
    ]);
    const again = await find();
    expect(again.standing).toBe("waiting");
    expect(again.skills.map((s) => s.state)).toEqual(["asked", "new"]);

    const { status, started } = await admin("approved");
    expect(status).toBe(200);
    expect(started).toHaveLength(1);
    expect(await listWaiting(env.DB)).toEqual([]);
    expect(await listRequested(env)).toHaveLength(1);
    expect(await skillRow("deploy")).toMatchObject({
      is_github_only: 1,
      installs: 0,
      origin: "github",
      needs_discovery: 0,
      needs_content_fetch: 1,
      skill_md_url:
        "https://raw.githubusercontent.com/Some-One/Tools/main/skills/deploy/SKILL.md",
    });
    expect(await listRequested(env)).toEqual([]);
  });

  test("goes straight in the next time", async () => {
    await ask("skills/deploy/SKILL.md");
    await admin("approved");
    await listRequested(env);
    expect(await ask("skills/review/SKILL.md")).toEqual({
      ok: true,
      result: { isKnown: true },
    });
    expect(startListing).toHaveBeenCalledOnce();
    await listRequested(env);
    expect(await skillRow("code-review")).toMatchObject({ is_delisted: 0 });
  });

  /** What the daily sync does about repos, every two weeks for each. */
  const identify = async () => {
    await identifyRepos(env, [SOURCE], Date.now() + 1);
    await applyIdentities(env);
  };

  test("someone else's repo under a name we list is looked at first", async () => {
    await list("deploy");
    // Not looked up yet, so it can't be told.
    expect((await find()).standing).toBe("known");
    await identify();
    expect((await find()).standing).toBe("known");
    repo.id = 78;
    expect((await find()).standing).toBe("new");
    // Waiting for the sync to see the new repo doesn't help, nor does a new name.
    await identify();
    expect(await skillRow("deploy")).toMatchObject({ github_repo_id: 78 });
    expect((await find()).standing).toBe("new");
    repo.full_name = "Some-One/Renamed";
    expect((await find()).standing).toBe("new");
  });

  test("a listed repo that was gone when we looked is nobody's", async () => {
    await list("deploy");
    repo.gone = true;
    await identify();
    // Its name was taken after that.
    repo.gone = false;
    expect((await find()).standing).toBe("new");
    await identify();
    expect((await find()).standing).toBe("new");
  });

  test("a listed repo that is gone for a while is still itself", async () => {
    await list("deploy");
    await identify();
    repo.gone = true;
    await identify();
    repo.gone = false;
    expect((await find()).standing).toBe("known");
  });

  test("an approval is for the repo it was asked for", async () => {
    await ask("skills/deploy/SKILL.md");
    await admin("approved");
    await listRequested(env);
    await identify();
    repo.id = 78;
    expect(await ask("skills/review/SKILL.md")).toMatchObject({
      result: { isKnown: false },
    });
    expect(startListing).not.toHaveBeenCalled();
    expect(await listRequested(env)).toEqual([]);
    expect(await listWaiting(env.DB)).toHaveLength(1);
    // Once this one is approved too, the rest of it goes straight in.
    await admin("approved");
    files["skills/more/SKILL.md"] = skillMd("more");
    expect(await ask("skills/more/SKILL.md")).toMatchObject({
      result: { isKnown: true },
    });
  });

  test("can be turned down, and that can be undone", async () => {
    await ask("skills/deploy/SKILL.md");
    expect((await admin("rejected")).started).toHaveLength(0);
    expect(await refusal(ask("skills/review/SKILL.md"))).toContain(
      "don’t list",
    );
    expect(await listRequested(env)).toEqual([]);
    expect((await admin("approved")).status).toBe(409);
    expect((await admin("rejected", true)).status).toBe(200);
    expect(await listWaiting(env.DB)).toHaveLength(1);
    // Approving can't be: the skills are up by then.
    await admin("approved");
    expect((await admin("approved", true)).status).toBe(409);
  });

  test("approving it also ends a hold on it", async () => {
    await env.DB.prepare(
      `INSERT INTO held_sources (source, status, held_at, skill_id, installs)
       VALUES (?1, 'held', 0, 'deploy', 700)`,
    )
      .bind(SOURCE)
      .run();
    await ask("skills/deploy/SKILL.md");
    await admin("approved");
    const status = () =>
      env.DB.prepare("SELECT status FROM held_sources").first("status");
    expect(await status()).toBe("approved");
    await env.DB.prepare("UPDATE held_sources SET status = 'rejected'").run();
    expect(await refusal(findSkills(LINK, deps()))).toContain("don’t list");
  });

  test("a skill left by the old add page doesn't make it known", async () => {
    await list("other");
    await env.DB.prepare("UPDATE skills SET is_public_add = 1").run();
    expect((await find()).standing).toBe("new");
  });
});

describe("what is asked for", () => {
  test("only a SKILL.md in the repo, read again from GitHub", async () => {
    for (const path of [
      "README.md",
      "../../other/repo/main/SKILL.md",
      "skills//SKILL.md",
      "/SKILL.md",
    ])
      expect(await refusal(ask(path)), path).toContain("Pick between");
    expect(await refusal(ask())).toContain("Pick between");
    const many = Array.from(
      { length: MAX_PER_REQUEST + 1 },
      (_, i) => `${i}/SKILL.md`,
    );
    expect(await refusal(ask(...many))).toContain("Pick between");
    expect(asked).toEqual([]);
    expect(await refusal(ask("made/up/SKILL.md"))).toContain("can’t be read");
    expect(await refusal(ask("docs/SKILL.md"))).toContain("can’t be read");
    expect(await listWaiting(env.DB)).toEqual([]);
  });

  test("each visitor has a daily limit", async () => {
    let answer = await ask("skills/deploy/SKILL.md");
    for (let i = 0; answer.ok && i < 20; i++)
      answer = await ask("skills/deploy/SKILL.md");
    expect(answer).toMatchObject({ message: expect.stringMatching(/a lot/) });
    const other = { ...deps(), visitor: "another" };
    expect(
      await requestSkills(
        { link: LINK, paths: ["skills/deploy/SKILL.md"] },
        other,
      ),
    ).toMatchObject({ ok: true });
  });

  test("a skill skills.sh lists meanwhile keeps its installs", async () => {
    await ask("skills/deploy/SKILL.md");
    await env.DB.prepare(
      `INSERT INTO skills (source, skill_id, name, installs, created_at, origin,
         last_seen_at) VALUES (?1, 'deploy', 'deploy', 40, 0, 'all-time', 0)`,
    )
      .bind(SOURCE)
      .run();
    await decideRequest(env.DB, SOURCE, "approved");
    expect(await listRequested(env)).toEqual([]);
    expect(await skillRow("deploy")).toMatchObject({
      is_github_only: 0,
      installs: 40,
    });
    const left = env.DB.prepare("SELECT count(*) AS n FROM skill_requests");
    expect(await left.first("n")).toBe(0);
  });

  test("a delisted skill comes back", async () => {
    await list("deploy");
    await env.DB.prepare("UPDATE skills SET is_delisted = 1").run();
    expect((await find()).skills[0]).toMatchObject({ state: "new" });
    await ask("skills/deploy/SKILL.md");
    await decideRequest(env.DB, SOURCE, "approved");
    await listRequested(env);
    expect(await skillRow("deploy")).toMatchObject({
      is_delisted: 0,
      needs_discovery: 0,
      needs_content_fetch: 1,
    });
  });
});

/** Voyage, over what `beforeEach` answers. */
const voyage = (answer: () => Response) => {
  const github = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) =>
    String(input).startsWith("https://api.voyageai.com/")
      ? answer()
      : github(input, init),
  );
};
async function runJob() {
  await using run = await introspectWorkflowInstance(env.ADD_REQUESTED, "job");
  await run.modify((m) => m.disableRetryDelays());
  await env.ADD_REQUESTED.create({ id: "job" });
  await run.waitForStatus("complete");
  return run.getOutput();
}

test("the job makes its vector too, without waiting for the daily sync", async () => {
  await ask("skills/deploy/SKILL.md");
  await decideRequest(env.DB, SOURCE, "approved");
  voyage(() =>
    Response.json({
      data: [{ index: 0, embedding: Array(1024).fill(0.5) }],
      usage: { total_tokens: 1 },
    }),
  );
  expect(await runJob()).toEqual({ listed: 1 });
  expect(await skillRow("deploy")).toMatchObject({
    has_embedding: 1,
    needs_embedding: 0,
  });
});

test("with those services down it's listed all the same, and they wait", async () => {
  await ask("skills/deploy/SKILL.md");
  await decideRequest(env.DB, SOURCE, "approved");
  voyage(() => new Response("down", { status: 503 }));
  expect(await runJob()).toEqual({ listed: 1 });
  expect(await skillRow("deploy")).toMatchObject({
    description: "About deploy",
    has_embedding: 0,
    needs_embedding: 1,
    needs_tagging: 1,
  });
});

test("the job lists it with its file, and skills.sh can adopt it later", async () => {
  await ask("skills/deploy/SKILL.md");
  await decideRequest(env.DB, SOURCE, "approved");
  expect(await runJob()).toEqual({ listed: 1 });
  expect(await skillRow("deploy")).toMatchObject({
    description: "About deploy",
    needs_content_fetch: 0,
    has_content_fetch_error: 0,
  });
  await list("deploy", 3);
  expect(await skillRow("deploy")).toMatchObject({
    is_github_only: 0,
    installs: 3,
  });
});

import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { matchRepo } from "../../shared/repoMatch";
import {
  ANON_DAILY_ANALYSES,
  ANON_LIMIT,
  REPO_UNREADABLE,
} from "../../src/lib/repo-match";
import type { VectorIndex } from "../../src/server/d1/database";
import { charge, check, MatchRefusal } from "../../src/server/d1/match-limits";
import { d1MatchBackend } from "../../src/server/d1/repo-match";
import { cleanUpMatches } from "../src/match-cleanup";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const VISITOR = "a".repeat(64);
const NOW = Date.parse("2026-12-20T12:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const vectorIndex = env.VECTORS as unknown as VectorIndex;
const run = (repo: string, visitor = VISITOR) =>
  matchRepo(
    `https://github.com/${repo}`,
    d1MatchBackend(env.DB, vectorIndex, visitor),
  );
const refusal = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (e: unknown) => {
      if (!(e instanceof MatchRefusal)) throw e;
      return e.code;
    },
  );

/** GitHub and Voyage. `etag` is the version of every repo's file list. */
function web({ etag = "v1", broken = "" } = {}) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      const kind = url.includes("/git/trees/")
        ? "tree"
        : url.startsWith("https://api.github.com/")
          ? "metadata"
          : url.startsWith("https://api.voyageai.com/")
            ? "embedding"
            : "file";
      calls.push(kind);
      if (kind === broken) return new Response("no", { status: 400 });
      if (kind === "tree") {
        return new Headers(init?.headers).get("if-none-match") === etag
          ? new Response(null, { status: 304 })
          : Response.json(
              { tree: [{ path: "package.json", type: "blob" }] },
              { headers: { etag } },
            );
      }
      if (kind === "metadata") {
        return Response.json({ default_branch: "main", description: etag });
      }
      if (kind === "embedding") {
        return Response.json({ data: [{ index: 0, embedding: [1, 0] }] });
      }
      return Response.json({ dependencies: { convex: "1" } });
    }),
  );
  return calls;
}

async function addSkill(
  id: number,
  name: string,
  vector: number[],
  row: Record<string, unknown> = {},
) {
  const all = {
    id,
    source: `o/r${id}`,
    skill_id: name,
    name,
    created_at: 1,
    origin: "all-time",
    last_seen_at: 1,
    ...row,
  };
  await env.DB.prepare(
    `INSERT INTO skills (${Object.keys(all).join(", ")})
     VALUES (${Object.keys(all).fill("?").join(", ")})`,
  )
    .bind(...Object.values(all))
    .run();
  await env.VECTORS.upsert([{ id: String(id), values: vector }]);
}

describe("a match", () => {
  test("ranks the nearest listed skills, one row per name", async () => {
    web();
    await addSkill(1, "far", [0, 1], { installs: 900_000 });
    await addSkill(2, "near", [1, 0.1], {
      installs: 10,
      description: "For convex",
      curated_owner: "o",
      worst_audit_status: "pass",
    });
    await addSkill(3, "near", [1, 0.2], { installs: 50 });
    await addSkill(4, "gone", [1, 0], { is_delisted: 1 });
    await addSkill(5, "copy", [1, 0], { is_duplicate: 1 });
    const result = await run("O/Repo");
    expect(result).toMatchObject({ error: null, repoName: "O/Repo" });
    expect(result.recommendations.map((r) => r.name)).toEqual(["near", "far"]);
    expect(result.recommendations[0]).toMatchObject({
      variantCount: 2,
      matchedPackages: ["convex"],
    });
    expect(result.recommendations[0]!.variants).toEqual([
      expect.objectContaining({ source: "o/r3", installs: 50 }),
      expect.objectContaining({
        source: "o/r2",
        curatedOwner: "o",
        worstAuditStatus: "pass",
      }),
    ]);
  });

  test("looks at 100 skills, in the order of their exact scores", async () => {
    web();
    for (let i = 1; i <= 101; i++) {
      await addSkill(i, `s${String(i).padStart(3, "0")}`, [1, i / 100]);
    }
    const names = (await run("o/repo")).recommendations.map((r) => r.name);
    // 60 rows at most.
    expect(names).toHaveLength(60);
    expect(names).toEqual([...names].sort());
    expect(names[0]).toBe("s001");
  });

  test("is reused while the repo hasn't changed, for a day, and free", async () => {
    await addSkill(1, "near", [1, 0]);
    web();
    const first = await run("o/repo");
    for (let i = 0; i < ANON_DAILY_ANALYSES + 2; i++) {
      const calls = web();
      expect(await run("O/REPO")).toEqual({ ...first, repoName: "O/REPO" });
      expect(calls).toEqual(["tree"]);
    }
    later(DAY + 1);
    const calls = web();
    await run("o/repo");
    // The file list is still good. Everything read from it is read again.
    expect(calls).toEqual(["tree", "metadata", "file", "embedding"]);
  });

  test.each(["metadata", "embedding"])(
    "is rebuilt on retry when a changed repo's %s call failed",
    async (broken) => {
      await addSkill(1, "near", [1, 0]);
      web();
      expect((await run("o/repo")).fingerprint?.description).toBe("v1");
      web({ etag: "v2", broken });
      expect((await run("o/repo")).error).not.toBeNull();
      web({ etag: "v2" });
      expect((await run("o/repo")).fingerprint?.description).toBe("v2");
      const calls = web({ etag: "v2" });
      await run("o/repo");
      expect(calls).toEqual(["tree"]);
    },
  );

  test("isn't kept when the search found nothing", async () => {
    web();
    expect((await run("o/repo")).recommendations).toEqual([]);
    await addSkill(1, "near", [1, 0]);
    expect((await run("o/repo")).recommendations).toHaveLength(1);
  });
});

describe("a repo that may not be read", () => {
  test.each([
    [
      "private, though the server's token can see it",
      () => Response.json({ default_branch: "main", private: true }),
    ],
    [
      "one GitHub won't describe",
      () => new Response("server error", { status: 502 }),
    ],
  ])("%s: refused, and nothing else is read", async (_name, describeRepo) => {
    const fetched: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => {
        fetched.push(String(input));
        return describeRepo();
      }),
    );
    expect((await run("o/r0")).error).toBe(REPO_UNREADABLE);
    expect(fetched).toEqual(["https://api.github.com/repos/o/r0"]);
  });
});

describe("the limits", () => {
  test("allow so many matches a day, and refill", async () => {
    await addSkill(1, "near", [1, 0]);
    web();
    for (let i = 0; i < ANON_DAILY_ANALYSES; i++) {
      expect((await run(`o/r${i}`)).error).toBeNull();
    }
    const calls = web();
    expect(await refusal(run("o/more"))).toBe(ANON_LIMIT);
    expect(calls).toEqual([]);
    // The demo repo and other visitors aren't affected.
    expect((await run("shadcn-ui/ui")).error).toBeNull();
    expect((await run("ShAdCn-Ui/Ui")).error).toBeNull();
    expect((await run("o/more", "b".repeat(64))).error).toBeNull();
    later(DAY / ANON_DAILY_ANALYSES);
    expect((await run("o/again")).error).toBeNull();
    expect(await refusal(run("o/another"))).toBe(ANON_LIMIT);
  });

  test("don't count a miss as a match, but do stop endless ones", async () => {
    web({ broken: "metadata" });
    for (let i = 0; i < 20; i++) {
      expect((await run(`o/r${i}`)).error).toBe(REPO_UNREADABLE);
      later(6000);
    }
    expect(await refusal(run("o/last"))).toBe("rate_limited");
  });

  test("stop a burst after 10, then let one through every 6 seconds", async () => {
    const one = () => refusal(charge(env.DB, ["repoAnalysis"], "v"));
    // At once: D1 runs one statement at a time, so exactly 10 get in.
    const answers = await Promise.all(Array.from({ length: 15 }, one));
    expect(answers.filter((a) => a === null)).toHaveLength(10);
    later(5900);
    expect(await one()).toBe("rate_limited");
    later(200);
    expect(await one()).toBeNull();
    expect(await one()).toBe("rate_limited");
  });

  test("take from none when one of them is out", async () => {
    for (let i = 0; i < 20; i++) {
      await charge(env.DB, ["repoAnalysisDaily"], "v");
    }
    const both = () =>
      charge(env.DB, ["repoAnalysis", "repoAnalysisDaily"], "v");
    for (let i = 0; i < 15; i++) {
      await expect(both()).rejects.toThrow("a lot of repos today");
    }
    for (let i = 0; i < 10; i++) await charge(env.DB, ["repoAnalysis"], "v");
    // Both out: the first one asked for answers.
    await expect(both()).rejects.toThrow("Wait a minute");
  });
});

test("what is kept about visitors is gone when the privacy page says", async () => {
  await addSkill(1, "near", [1, 0]);
  web();
  await run("o/repo");
  const count = async (table: string) =>
    (await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{
      n: number;
    }>())!.n;
  later(19 * HOUR);
  expect(await cleanUpMatches(env.DB, Date.now())).toEqual({
    summaries: 0,
    visitors: 0,
  });
  // Three hourly runs could fail and it would still go within 24 hours.
  later(1.5 * HOUR);
  await cleanUpMatches(env.DB, Date.now());
  expect(await count("repo_match_cache")).toBe(0);
  expect(await count("rate_limits")).toBe(3);
  // Used every day, and gone all the same, before the week is over.
  for (let i = 0; i < 5; i++) {
    later(DAY);
    await charge(env.DB, ["repoAnalysisDaily"], VISITOR);
  }
  later(12 * HOUR);
  await cleanUpMatches(env.DB, Date.now());
  expect(await count("rate_limits")).toBe(0);
  await check(env.DB, ["repoAnalysisDaily"], VISITOR);
});

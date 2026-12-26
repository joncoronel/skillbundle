/**
 * Tests for the repo-match gates in convex/recommendations.ts: the secret, the
 * per-visitor allowance, and the free demo repo. These exercise the gates, not
 * the downstream GitHub/embedding pipeline: fetch is stubbed to reject, so a run
 * that gets past a gate comes back as a fetch-error result, fast and offline.
 */
import { vi, test, expect, describe, beforeEach, afterEach } from "vitest";
import { ConvexError } from "convex/values";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { api, internal } from "../convex/_generated/api";
import { makeTest } from "./_setup";
import {
  ANON_DAILY_ANALYSES,
  ANON_LIMIT,
  REPO_UNREADABLE,
} from "../src/lib/repo-match";

type TestHandle = ReturnType<typeof makeTest>;

const SECRET = "test-repo-match-secret";
const VISITOR = "a".repeat(64);

function setup() {
  const t = makeTest();
  rateLimiterTest.register(t);
  return t;
}

/** The ConvexError code a call refused with, or null when it resolved. */
async function refusalCode(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise;
    return null;
  } catch (err) {
    expect(err).toBeInstanceOf(ConvexError);
    return (err as ConvexError<{ code: string }>).data.code;
  }
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new Error("network disabled in test")),
  );
  vi.stubEnv("REPO_MATCH_SECRET", SECRET);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("analyzeRepoAnonymous", () => {
  test("rejects a bad secret", async () => {
    const t = setup();
    expect(
      await refusalCode(
        t.action(api.recommendations.analyzeRepoAnonymous, {
          repoUrl: "https://github.com/vercel/next.js",
          visitorKey: VISITOR,
          secret: "wrong",
        }),
      ),
    ).toBe("unauthorized");
  });

  test("rejects everything when the deployment has no secret set", async () => {
    vi.stubEnv("REPO_MATCH_SECRET", "");
    const t = setup();
    expect(
      await refusalCode(
        t.action(api.recommendations.analyzeRepoAnonymous, {
          repoUrl: "https://github.com/vercel/next.js",
          visitorKey: VISITOR,
          secret: "",
        }),
      ),
    ).toBe("unauthorized");
  });

  test("invalid URL short-circuits before the gate", async () => {
    const t = setup();
    const result = await t.action(api.recommendations.analyzeRepoAnonymous, {
      repoUrl: "not a repo",
      visitorKey: VISITOR,
      secret: SECRET,
    });
    expect(result).toEqual({
      error: "Invalid GitHub URL",
      repoName: "",
      fingerprint: null,
      recommendations: [],
    });
  });

  const runAnon = (t: TestHandle, visitorKey: string, i: number) =>
    t.action(api.recommendations.analyzeRepoAnonymous, {
      // A different uncached repo each time, so every run is fresh work.
      repoUrl: `https://github.com/o/r${i}`,
      visitorKey,
      secret: SECRET,
    });

  /** Spend `count` units of one limit for one key, as real runs would. */
  async function spend(
    t: TestHandle,
    name: "repoAnalysisAnonymous" | "repoAnalysisDaily",
    key: string,
    count: number,
  ) {
    for (let i = 0; i < count; i++) {
      await t.mutation(internal.rateLimits.enforce, {
        checks: [{ name, key }],
      });
    }
  }

  test("a spent allowance refuses before any GitHub call", async () => {
    const t = setup();
    await spend(t, "repoAnalysisAnonymous", VISITOR, ANON_DAILY_ANALYSES);
    expect(await refusalCode(runAnon(t, VISITOR, 0))).toBe(ANON_LIMIT);
    // Another visitor has their own allowance.
    expect(await refusalCode(runAnon(t, "b".repeat(64), 0))).toBeNull();
  });

  test("a successful fresh run spends the allowance", async () => {
    const t = setup();
    // A describable repo plus an embedding is enough for an error-free run.
    vi.stubEnv("VOYAGE_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        if (/^https:\/\/api\.github\.com\/repos\/o\/r\d+$/.test(url)) {
          return Response.json({
            default_branch: "main",
            description: "A test repo",
            topics: [],
          });
        }
        if (url.startsWith("https://api.voyageai.com/")) {
          return Response.json({
            data: [{ index: 0, embedding: Array(512).fill(0.1) }],
          });
        }
        return new Response("not found", { status: 404 });
      }),
    );

    for (let i = 0; i < ANON_DAILY_ANALYSES; i++) {
      const result = await runAnon(t, VISITOR, i);
      expect(result.error).toBeNull();
    }
    expect(await refusalCode(runAnon(t, VISITOR, 99))).toBe(ANON_LIMIT);
  });

  test("the demo repo runs with the allowance spent, in any casing", async () => {
    const t = setup();
    await spend(t, "repoAnalysisAnonymous", VISITOR, ANON_DAILY_ANALYSES);
    for (const repoUrl of [
      "https://github.com/shadcn-ui/ui",
      "https://github.com/ShAdCn-Ui/Ui",
    ]) {
      const result = await t.action(api.recommendations.analyzeRepoAnonymous, {
        repoUrl,
        visitorKey: VISITOR,
        secret: SECRET,
      });
      expect(result.error).toBe(REPO_UNREADABLE);
    }
  });

  test("a private repo the server's token can see is refused, and nothing else is read", async () => {
    const t = setup();
    const fetched: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        fetched.push(url);
        return Response.json({ default_branch: "main", private: true });
      }),
    );
    expect((await runAnon(t, VISITOR, 0)).error).toBe(REPO_UNREADABLE);
    expect(fetched).toEqual(["https://api.github.com/repos/o/r0"]);
  });

  test("a repo GitHub won't describe is refused before its files are listed", async () => {
    const t = setup();
    const fetched: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        fetched.push(url);
        // Metadata fails; the tree would answer.
        return url.includes("/git/trees/")
          ? Response.json({ tree: [{ path: "package.json", type: "blob" }] })
          : new Response("server error", { status: 502 });
      }),
    );
    expect((await runAnon(t, VISITOR, 0)).error).toBe(REPO_UNREADABLE);
    expect(fetched).toEqual(["https://api.github.com/repos/o/r0"]);
  });

  test("a miss doesn't spend the allowance", async () => {
    const t = setup();
    // Every run is a fetch error (fetch is stubbed).
    for (let i = 0; i <= ANON_DAILY_ANALYSES; i++) {
      const result = await runAnon(t, VISITOR, i);
      expect(result.error).toBe(REPO_UNREADABLE);
    }
  });

  test("the daily attempt budget bounds misses", async () => {
    const t = setup();
    await spend(t, "repoAnalysisDaily", `visitor:${VISITOR}`, 20);
    expect(await refusalCode(runAnon(t, VISITOR, 0))).toBe("rate_limited");
  });

  test("cache hits don't touch the allowance", async () => {
    const t = setup();
    await t.run(async (ctx) => {
      await ctx.db.insert("githubTreeCache", {
        repo: "o/cached",
        branch: "main",
        etag: "etag",
        dependencyFilePaths: [],
        cachedAt: Date.now(),
      });
      await ctx.db.insert("repoFingerprintCache", {
        cacheKey: "o/cached",
        fingerprint: {
          packages: [],
          configFiles: [],
          languages: [],
          topics: [],
        },
        embedding: [],
        cachedAt: Date.now(),
        recommendations: [],
      });
    });
    for (let i = 0; i < ANON_DAILY_ANALYSES + 2; i++) {
      const result = await t.action(api.recommendations.analyzeRepoAnonymous, {
        repoUrl: "https://github.com/o/cached",
        visitorKey: VISITOR,
        secret: SECRET,
      });
      expect(result.error).toBeNull();
    }
  });

  // A run that fails after reading a changed repo's new file list must not mark
  // that list as seen, or the retry serves the old matches as current.
  test.each(["metadata", "embedding"])(
    "a changed repo is rebuilt on retry after its %s call fails",
    async (failing) => {
      const t = setup();
      vi.stubEnv("VOYAGE_API_KEY", "test-key");
      await t.run(async (ctx) => {
        await ctx.db.insert("githubTreeCache", {
          repo: "o/changed",
          branch: "main",
          etag: "old",
          dependencyFilePaths: [],
          cachedAt: Date.now(),
        });
        await ctx.db.insert("repoFingerprintCache", {
          cacheKey: "o/changed",
          fingerprint: {
            packages: [],
            configFiles: [],
            languages: [],
            topics: [],
            description: "Before",
          },
          embedding: [],
          cachedAt: Date.now(),
          recommendations: [],
        });
      });

      let broken = true;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
          const url = String(input instanceof Request ? input.url : input);
          const fail = (call: string) => broken && failing === call;
          if (url.includes("/git/trees/")) {
            return new Headers(init?.headers).get("if-none-match") === "new"
              ? new Response(null, { status: 304 })
              : Response.json({ tree: [] }, { headers: { etag: "new" } });
          }
          if (url === "https://api.github.com/repos/o/changed") {
            return fail("metadata")
              ? new Response("server error", { status: 502 })
              : Response.json({ default_branch: "main", description: "After" });
          }
          if (url.startsWith("https://api.voyageai.com/")) {
            return fail("embedding")
              ? new Response("bad request", { status: 400 })
              : Response.json({
                  data: [{ index: 0, embedding: Array(512).fill(0.1) }],
                });
          }
          return new Response("not found", { status: 404 });
        }),
      );
      const run = () =>
        t.action(api.recommendations.analyzeRepoAnonymous, {
          repoUrl: "https://github.com/o/changed",
          visitorKey: VISITOR,
          secret: SECRET,
        });

      expect((await run()).error).not.toBeNull();
      broken = false;
      const retried = await run();
      expect(retried.error).toBeNull();
      expect(retried.fingerprint?.description).toBe("After");

      // And once it has worked, the new list is remembered.
      const tree = await t.run((ctx) =>
        ctx.db.query("githubTreeCache").unique(),
      );
      expect(tree?.etag).toBe("new");
    },
  );
});

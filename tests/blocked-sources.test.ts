/**
 * The source blocklist (convex/lib/blockedSources.ts): a blocked source can't
 * get in or come back, has no page or install command, and the purge takes
 * down what is already listed without touching its neighbours.
 */
import { describe, expect, test, vi } from "vitest";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { api, internal } from "../convex/_generated/api";
import { isBlockedSource } from "../convex/lib/blockedSources";
import { LEADERBOARD_COUP_REPOS } from "../convex/lib/blockedRepos";
import { resolveCondition } from "../src/lib/monitoring/conditions";
import { generateInstallCommands } from "../src/lib/install-commands";
import { skillPageTag } from "../src/lib/cache-tags";
import { makeTest } from "./_setup";

const REPO = "glade2059/godot-gdscript-kit";
const SITE = "vercel-react-kit.surge.sh";
const GOOD = "github/spec-kit";

type T = ReturnType<typeof makeTest>;

async function seed(t: T, source: string, isDelisted = false) {
  await t.run(async (ctx) => {
    const base = { source, skillId: "s", name: "s", installs: 900 };
    const skillDocId = await ctx.db.insert("skills", {
      ...base,
      leaderboard: "all-time",
      lastSynced: 0,
      content: "body",
      isDelisted,
    });
    await ctx.db.insert("skillSummaries", {
      ...base,
      skillDocId,
      isDelisted,
      lastSeenInApi: 0,
    });
  });
}

const live = (t: T) =>
  t.run(async (ctx) =>
    (await ctx.db.query("skillSummaries").collect())
      .filter((s) => !s.isDelisted)
      .map((s) => s.source)
      .sort(),
  );

const upsert = (t: T, sources: string[]) =>
  t.mutation(internal.skills.upsertSkillsBatch, {
    leaderboard: "all-time",
    skills: sources.map((source) => ({
      source,
      skillId: "s",
      name: "s",
      installs: 1000,
      isDuplicate: false,
    })),
  });

describe("isBlockedSource", () => {
  test("blocks listed repos in any case, and surge.sh with its subdomains", () => {
    for (const s of [REPO, REPO.toUpperCase(), SITE, "surge.sh"]) {
      expect(isBlockedSource(s), s).toBe(true);
    }
  });

  test("leaves lookalikes alone", () => {
    for (const s of [
      GOOD,
      "glade2059/other",
      "notsurge.sh",
      "surge.sh.example.com",
      "someone/surge.sh",
    ]) {
      expect(isBlockedSource(s), s).toBe(false);
    }
  });

  test("every listed repo is a lowercase owner/repo, or it would never match", () => {
    for (const r of LEADERBOARD_COUP_REPOS) {
      expect(r).toMatch(/^[a-z0-9-]+\/[a-z0-9._-]+$/);
    }
  });
});

test("a sync neither inserts nor relists a blocked source", async () => {
  const t = makeTest();
  await seed(t, REPO, true);
  await upsert(t, [REPO, SITE, GOOD]);
  expect(await live(t)).toEqual([GOOD]);
});

test("both add flows and bundle saving refuse a blocked source", async () => {
  // Anything reaching the network would mean the refusal came too late.
  const fetched = vi.fn(() => Promise.reject(new Error("no network")));
  vi.stubGlobal("fetch", fetched);
  try {
    const t = makeTest();
    rateLimiterTest.register(t);
    await seed(t, REPO);
    await t.run((ctx) =>
      ctx.db.insert("users", { name: "U", externalId: "user_1" }),
    );
    const asUser = t.withIdentity({ subject: "user_1", emailVerified: true });
    const input = `${REPO}/s`;
    await expect(
      asUser.action(api.skills.addSkillManuallyPublic, { input }),
    ).rejects.toThrow(/reported for publishing malicious/);
    await expect(
      asUser.action(api.githubOnly.previewGitHubSkillPublic, { input }),
    ).rejects.toThrow(/reported for publishing malicious/);
    await expect(
      asUser.mutation(api.bundles.createBundle, {
        name: "b",
        skills: [{ source: REPO, skillId: "s" }],
      }),
    ).rejects.toThrow(/blocked because/);
    expect(fetched).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

test("a blocked skill has no page, listing or content, even before the purge", async () => {
  const t = makeTest();
  await seed(t, REPO);
  await seed(t, GOOD);
  const ref = { source: REPO, skillId: "s" };
  expect(await t.query(api.skills.getBySourceAndSkillId, ref)).toBeNull();
  expect(await t.query(api.skills.listBySource, { source: REPO })).toEqual([]);
  expect((await t.query(api.skills.getContent, ref)).content).toBeNull();
  expect(
    await t.query(api.skills.getBySourceAndSkillId, {
      source: GOOD,
      skillId: "s",
    }),
  ).not.toBeNull();
});

test("a blocked site's index gives no install base", async () => {
  const t = makeTest();
  await t.run(async (ctx) => {
    for (const source of [SITE, "bun.sh"]) {
      await ctx.db.insert("wellKnownIndexes", {
        source,
        basePath: "",
        indexUrl: null,
        skillNames: ["s"],
        checkedAt: 0,
      });
    }
  });
  const got = await t.query(api.wellKnown.wellKnownSkillNames, {
    sources: [SITE, "bun.sh"],
  });
  expect(Object.keys(got)).toEqual(["bun.sh"]);
});

test("a skill blocked after it was bundled stays visible but gets no command", async () => {
  const t = makeTest();
  await seed(t, REPO);
  await seed(t, GOOD);
  const skills = await t.query(api.bundles.resolveSkills, {
    skills: [
      { source: REPO, skillId: "s" },
      { source: GOOD, skillId: "s" },
    ],
  });
  expect(skills[0]).toMatchObject({ isBlocked: true, isDelisted: true });
  expect(generateInstallCommands(skills, {}).map((c) => c.source)).toEqual([
    GOOD,
  ]);
});

test("a bundle holding a since-blocked skill can still be edited", async () => {
  const t = makeTest();
  for (const s of [REPO, SITE, GOOD]) await seed(t, s);
  const bundleId = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "U", externalId: "u" });
    return await ctx.db.insert("bundles", {
      userId,
      name: "b",
      urlId: "b",
      skills: [{ source: REPO, skillId: "s" }],
      isPublic: false,
      createdAt: 0,
      updatedAt: 0,
    });
  });
  const save = (...sources: string[]) =>
    t.withIdentity({ subject: "u" }).mutation(api.bundles.updateBundleSkills, {
      bundleId,
      skills: sources.map((source) => ({ source, skillId: "s" })),
    });
  expect(await save(REPO, GOOD)).toEqual({ skillCount: 2 });
  await expect(save(REPO, GOOD, SITE)).rejects.toThrow(/blocked because/);
});

test("blocked outranks every other condition", () => {
  expect(resolveCondition({ isBlocked: true, isDelisted: true }, "audit")).toBe(
    "blocked",
  );
});

test("the namesake line never points at a blocked skill", async () => {
  const t = makeTest();
  await seed(t, REPO);
  await seed(t, GOOD);
  await t.run(async (ctx) => {
    for (const s of await ctx.db.query("skillSummaries").collect()) {
      await ctx.db.patch(s._id, { installs: s.source === REPO ? 90_000 : 5 });
    }
  });
  const got = await t.query(api.duplicates.getSkillCopies, {
    source: GOOD,
    skillId: "s",
  });
  expect(got.popularNamesake).toBeNull();
});

test("purge: the dry run changes nothing, the real one takes down only blocked rows", async () => {
  vi.useFakeTimers();
  try {
    const t = makeTest();
    for (const s of [REPO, SITE, GOOD]) await seed(t, s);
    await t.run((ctx) =>
      ctx.db.insert("wellKnownIndexes", {
        source: SITE,
        basePath: "",
        indexUrl: null,
        skillNames: ["s"],
        checkedAt: 0,
      }),
    );

    const dry = await t.action(internal.blockedSources.purge, { dryRun: true });
    expect(dry).toEqual({ done: true, dryRun: true, skills: 2, sources: 2 });
    expect(await live(t)).toHaveLength(3);

    await t.action(internal.blockedSources.purge, {});
    expect(await live(t)).toEqual([GOOD]);

    const after = await t.run(async (ctx) => ({
      indexes: (await ctx.db.query("wellKnownIndexes").collect()).length,
      queued: (await ctx.db.query("pendingRevalidations").collect())
        .map((r) => r.tag)
        .sort(),
      scheduled: (
        await ctx.db.system.query("_scheduled_functions").collect()
      ).map((f) => f.name),
    }));
    expect(after.indexes).toBe(0);
    expect(after.queued).toEqual(
      [skillPageTag(REPO, "s"), skillPageTag(SITE, "s")].sort(),
    );
    expect(after.scheduled.some((n) => n.includes("syncCatalog"))).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

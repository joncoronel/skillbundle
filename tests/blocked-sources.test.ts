/**
 * The source blocklist (convex/lib/blockedSources.ts): a blocked source can't
 * get in or come back, has no page or install command, and the purge takes
 * down what is already listed without touching its neighbours.
 */
import { beforeAll, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { isBlockedSource, OTHER_REPOS } from "../convex/lib/blockedSources";
import {
  LEADERBOARD_COUP_REPOS,
  SAME_DAY_COPY_REPOS,
} from "../convex/lib/blockedRepos";
import { skillPageTag } from "../src/lib/cache-tags";
import { makeTest } from "./_setup";

const REPO = "glade2059/godot-gdscript-kit";
const SITE = "vercel-react-kit.surge.sh";
const GOOD = "github/spec-kit";

const ADMIN = "admin@example.com";
beforeAll(() => {
  // Read once, when devStats.ts first loads.
  process.env.ADMIN_EMAILS = ADMIN;
});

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
    for (const r of [
      ...LEADERBOARD_COUP_REPOS,
      ...SAME_DAY_COPY_REPOS,
      ...OTHER_REPOS,
    ]) {
      expect(isBlockedSource(r), r).toBe(true);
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

test("both add flows refuse a blocked source, even for an admin", async () => {
  // Anything reaching the network would mean the refusal came too late.
  const fetched = vi.fn(() => Promise.reject(new Error("no network")));
  vi.stubGlobal("fetch", fetched);
  try {
    const t = makeTest();
    await seed(t, REPO);
    const asAdmin = t.withIdentity({
      subject: "admin",
      email: ADMIN,
      emailVerified: true,
    });
    const input = `${REPO}/s`;
    await expect(
      asAdmin.action(api.skills.addSkillManually, { input }),
    ).rejects.toThrow(/publishes malicious or fake skills/);
    await expect(
      asAdmin.action(api.githubOnly.previewGitHubSkill, { input }),
    ).rejects.toThrow(/publishes malicious or fake skills/);
    expect(fetched).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

test("an add is refused when GitHub answers with a blocked repo's name", async () => {
  // GitHub redirects a renamed repo, so the old name reaches the blocked one.
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      return url === "https://api.github.com/repos/glade2059/old-name"
        ? Response.json({ full_name: REPO, default_branch: "main" })
        : new Response("not found", { status: 404 });
    }),
  );
  try {
    const t = makeTest().withIdentity({
      subject: "admin",
      email: ADMIN,
      emailVerified: true,
    });
    await expect(
      t.action(api.githubOnly.previewGitHubSkill, {
        input: "glade2059/old-name/s",
      }),
    ).rejects.toThrow(/publishes malicious or fake skills/);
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
      needId: (await ctx.db.query("skillSummaries").collect())
        .filter((s) => s.needsRepoResolution)
        .map((s) => s.source),
      indexes: (await ctx.db.query("wellKnownIndexes").collect()).length,
      queued: (await ctx.db.query("pendingRevalidations").collect())
        .map((r) => r.tag)
        .sort(),
      scheduled: (
        await ctx.db.system.query("_scheduled_functions").collect()
      ).map((f) => f.name),
    }));
    expect(after.indexes).toBe(0);
    // Its id is how a new name for it is recognised. A site has none.
    expect(after.needId).toEqual([REPO]);
    expect(after.queued).toEqual(
      [skillPageTag(REPO, "s"), skillPageTag(SITE, "s")].sort(),
    );
    expect(after.scheduled.some((n) => n.includes("syncCatalog"))).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

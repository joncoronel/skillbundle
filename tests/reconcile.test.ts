/**
 * Tests for reconcileUnseenSkills classification (convex/reconcile.ts).
 *
 * The dead-alias skip is the qu-skills inflation guard: a stale, content-healthy
 * row whose repo was renamed (repoLiveName != source) must NOT be refreshed from
 * the detail endpoint (which serves a stale inflated count for the old name).
 * The dryRun path classifies without any detail calls or writes, so we assert
 * the dead alias is excluded from the healthy/refresh set.
 */
import { beforeEach, test, expect, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import type { MutationCtx } from "../convex/_generated/server";
import { MAX_REFRESH_PER_RUN } from "../convex/reconcile";
import {
  getSkillDetail,
  SkillsApiNotFoundError,
  SkillsApiRateLimitError,
} from "../convex/lib/skillsApi";
import { makeTest } from "./_setup";

vi.mock("../convex/lib/skillsApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../convex/lib/skillsApi")>()),
  getSkillDetail: vi.fn(),
}));
vi.mock("../convex/lib/skillsAuth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../convex/lib/skillsAuth")>()),
  loadSkillsAuth: vi.fn(async () => ({})),
}));

const DAY = 24 * 60 * 60 * 1000;
const STALE = Date.now() - 8 * DAY; // past the weekly cutoff

/** skills.sh answers for every skill except those under "gone/". */
const upstream = async (_auth: unknown, source: string, slug: string) => {
  if (source.startsWith("gone/")) throw new SkillsApiNotFoundError("404");
  return { source, slug, installs: 777, files: [] } as unknown as Awaited<
    ReturnType<typeof getSkillDetail>
  >;
};
beforeEach(() => {
  vi.mocked(getSkillDetail).mockReset().mockImplementation(upstream);
});

type T = ReturnType<typeof makeTest>;
/** Run the job to its end, following the continuations it schedules. */
async function runToEnd(t: T, args = {}) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    await t.action(internal.reconcile.reconcileUnseenSkills, args);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  } finally {
    vi.useRealTimers();
  }
}
const installsOf = (t: T, source: string) =>
  t.run(
    async (ctx) =>
      (await ctx.db.query("skillSummaries").collect()).find(
        (s) => s.source === source,
      )?.installs,
  );

async function seedStaleSummary(
  ctx: MutationCtx,
  fields: {
    source: string;
    skillId: string;
    repoLiveName?: string;
    seenAt?: number;
    installs?: number;
  },
) {
  const seenAt = fields.seenAt ?? STALE;
  const skillDocId = await ctx.db.insert("skills", {
    source: fields.source,
    skillId: fields.skillId,
    name: fields.skillId,
    installs: fields.installs ?? 100,
    leaderboard: "all-time",
    lastSynced: seenAt,
    lastSeenInApi: seenAt,
    isDelisted: false,
  });
  await ctx.db.insert("skillSummaries", {
    source: fields.source,
    skillId: fields.skillId,
    name: fields.skillId,
    installs: fields.installs ?? 100,
    lastSeenInApi: seenAt,
    skillDocId,
    isDelisted: false,
    // Content-healthy: discovered SKILL.md, no fetch error, discovery not exhausted.
    hasSkillMdUrl: true,
    hasContentFetchError: false,
    discoveryFailCount: 0,
    repoLiveName: fields.repoLiveName,
  });
}

test("reconcile dryRun excludes dead aliases from the healthy refresh set", async () => {
  const t = makeTest();

  await t.run(async (ctx) => {
    // Normal healthy off-board skill (live): repoLiveName === source -> refresh.
    await seedStaleSummary(ctx, {
      source: "owner/live",
      skillId: "s",
      repoLiveName: "owner/live",
    });
    // Not a rename: GitHub capitalises the name and skills.sh lowercases it.
    await seedStaleSummary(ctx, {
      source: "cased/repo",
      skillId: "s",
      repoLiveName: "Cased/Repo",
    });
    // Dead alias: content-healthy but renamed (repoLiveName != source) -> must be
    // skipped so reconcile never re-fetches its inflated detail count.
    await seedStaleSummary(ctx, {
      source: "owner/old",
      skillId: "s",
      repoLiveName: "owner/new",
    });
  });

  const res = await t.action(internal.reconcile.reconcileUnseenSkills, {
    dryRun: true,
  });

  expect(res.due).toBe(2); // owner/live and cased/repo
  expect(res.skipped).toBe(1); // owner/old, a dead alias
  expect(getSkillDetail).not.toHaveBeenCalled();
});

test("a skill is refreshed once it has gone a week unseen, not before", async () => {
  const t = makeTest();
  await t.run(async (ctx) => {
    await seedStaleSummary(ctx, { source: "due/repo", skillId: "s" });
    await seedStaleSummary(ctx, {
      source: "recent/repo",
      skillId: "s",
      seenAt: Date.now() - 6 * DAY,
    });
  });
  await runToEnd(t);
  expect(await installsOf(t, "due/repo")).toBe(777);
  expect(await installsOf(t, "recent/repo")).toBe(100);
});

test("a skill with 500+ installs is refreshed daily", async () => {
  const t = makeTest();
  await t.run(async (ctx) => {
    const popular = { skillId: "s", installs: 500 };
    await seedStaleSummary(ctx, {
      ...popular,
      source: "yesterday/repo",
      seenAt: Date.now() - DAY,
    });
    await seedStaleSummary(ctx, {
      ...popular,
      source: "today/repo",
      seenAt: Date.now() - DAY / 2,
    });
  });
  await runToEnd(t);
  expect(await installsOf(t, "yesterday/repo")).toBe(777);
  expect(await installsOf(t, "today/repo")).toBe(500);
});

test("a full page of deleted skills doesn't hold up the live one behind it", async () => {
  const t = makeTest();
  await t.run(async (ctx) => {
    for (let n = 0; n < 150; n++)
      await seedStaleSummary(ctx, {
        source: `gone/r${n}`,
        skillId: "s",
        seenAt: STALE - DAY,
      });
    await seedStaleSummary(ctx, { source: "live/repo", skillId: "s" });
  });
  await runToEnd(t);
  expect(await installsOf(t, "live/repo")).toBe(777);
  expect(getSkillDetail).toHaveBeenCalledTimes(151);
});

test("a run stops at its call limit, oldest first, instead of giving up", async () => {
  const t = makeTest();
  await t.run(async (ctx) => {
    await seedStaleSummary(ctx, { source: "newer/repo", skillId: "s" });
    await seedStaleSummary(ctx, {
      source: "oldest/repo",
      skillId: "s",
      seenAt: STALE - DAY,
    });
  });
  await runToEnd(t, { attempted: MAX_REFRESH_PER_RUN - 1 });
  expect(await installsOf(t, "oldest/repo")).toBe(777);
  expect(await installsOf(t, "newer/repo")).toBe(100);
});

test("a rate limit resumes on the same page without losing a skill", async () => {
  const t = makeTest();
  await t.run(async (ctx) => {
    for (const source of ["a/a", "b/b", "c/c"])
      await seedStaleSummary(ctx, { source, skillId: "s" });
  });
  vi.mocked(getSkillDetail)
    .mockImplementationOnce(upstream)
    .mockRejectedValueOnce(new SkillsApiRateLimitError(30));
  await runToEnd(t);
  for (const source of ["a/a", "b/b", "c/c"])
    expect(await installsOf(t, source)).toBe(777);
  expect(getSkillDetail).toHaveBeenCalledTimes(4);
});

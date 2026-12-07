/**
 * syncSkills' walk: it reschedules itself every SYNC_PAGES_PER_RUN pages, and a
 * listing page that fails is retried on a delay instead of ending the walk as
 * if it were complete (what let a single skills.sh 500 cut a day's sync short
 * until Oct 2026). Scheduled continuations are read back from the scheduler's
 * system table and invoked by hand, so the content chain the terminal kicks
 * off never runs here.
 */
import { vi, test, expect, beforeEach } from "vitest";
import { internal } from "../convex/_generated/api";
import { makeTest } from "./_setup";

vi.mock("../convex/lib/skillsApi", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../convex/lib/skillsApi")>();
  return { ...actual, listSkills: vi.fn() };
});

import { listSkills } from "../convex/lib/skillsApi";

beforeEach(() => {
  vi.clearAllMocks();
});

const LAST_PAGE = 11; // 12 pages: one more invocation than SYNC_PAGES_PER_RUN

function pageOf(page: number) {
  return {
    data: [
      {
        id: `example.com/skill-${page}`,
        slug: `skill-${page}`,
        name: `Skill ${page}`,
        source: "example.com",
        installs: 1000 - page,
        sourceType: "well-known" as const,
        installUrl: null,
        url: `https://skills.sh/example.com/skill-${page}`,
      },
    ],
    pagination: {
      page,
      perPage: 500,
      total: LAST_PAGE + 1,
      hasMore: page < LAST_PAGE,
    },
  };
}

async function scheduled(t: ReturnType<typeof makeTest>, name: string) {
  return await t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").collect()).filter(
      (f) => f.name.includes(name) && f.state.kind === "pending",
    ),
  );
}

async function skillCount(t: ReturnType<typeof makeTest>) {
  return await t.run(
    async (ctx) => (await ctx.db.query("skills").collect()).length,
  );
}

test("the walk hands its position to the next invocation", async () => {
  const t = makeTest();
  vi.mocked(listSkills).mockImplementation(async (_auth, { page }) =>
    pageOf(page ?? 0),
  );

  await t.action(internal.skills.syncSkills, {});

  expect(await skillCount(t)).toBe(10);
  const [next] = await scheduled(t, "syncSkills");
  expect(next.args[0]).toMatchObject({
    page: 10,
    totalSynced: 10,
    pageFailures: 0,
  });
  // The terminal hasn't run yet.
  expect(await scheduled(t, "markDelistedSkills")).toHaveLength(0);

  await t.action(internal.skills.syncSkills, next.args[0]);

  expect(await skillCount(t)).toBe(12);
  expect(await scheduled(t, "markDelistedSkills")).toHaveLength(1);
  // Ranks continue across the hand-off.
  const ranks = await t.run(async (ctx) =>
    (await ctx.db.query("skillSummaries").collect())
      .map((s) => s.installRank)
      .sort((a, b) => a! - b!),
  );
  expect(ranks.at(-1)).toBe(5001 + 500); // page 11, row 1 → rank 11*500+1
});

test("a failing page is retried later, not treated as the end", async () => {
  const t = makeTest();
  vi.mocked(listSkills).mockImplementation(async (_auth, { page }) => {
    if (page === 1) throw new Error("skills.sh API 500 on /skills");
    return pageOf(page ?? 0);
  });

  await t.action(internal.skills.syncSkills, {});

  expect(await skillCount(t)).toBe(1);
  const [retry] = await scheduled(t, "syncSkills");
  expect(retry.args[0]).toMatchObject({ page: 1, pageFailures: 1 });
  expect(await scheduled(t, "markDelistedSkills")).toHaveLength(0);

  // skills.sh recovers before the retry fires.
  vi.mocked(listSkills).mockImplementation(async (_auth, { page }) =>
    pageOf(page ?? 0),
  );
  await t.action(internal.skills.syncSkills, retry.args[0]);
  expect(await skillCount(t)).toBe(11);
});

test("after the last delayed retry the walk ends and says so", async () => {
  const t = makeTest();
  vi.mocked(listSkills).mockRejectedValue(new Error("skills.sh API 500"));
  const error = vi.spyOn(console, "error").mockImplementation(() => {});

  await t.action(internal.skills.syncSkills, { page: 4, pageFailures: 5 });

  expect(await scheduled(t, "syncSkills")).toHaveLength(0);
  // Delisting and the content chain still run; the 30-day window absorbs it.
  expect(await scheduled(t, "markDelistedSkills")).toHaveLength(1);
  expect(
    error.mock.calls.some((c) => String(c[0]).includes("GAVE UP at page 4")),
  ).toBe(true);
  error.mockRestore();
});

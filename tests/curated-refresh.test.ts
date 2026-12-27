/** Which official skills get their count looked up (convex/curatedRefresh.ts). */
import { expect, test, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import { drainRefreshBatch } from "../convex/lib/detailRefresh";
import { revalidateSiteTag } from "../convex/lib/revalidate";
import { makeTest } from "./_setup";

vi.mock("../convex/lib/detailRefresh", () => ({ drainRefreshBatch: vi.fn() }));
vi.mock("../convex/lib/revalidate", () => ({ revalidateSiteTag: vi.fn() }));

test("an official skill is refreshed whether or not it was ever ranked", async () => {
  const t = makeTest();
  const add = (skillId: string, more: Record<string, unknown>) =>
    t.run(async (ctx) => {
      const row = { source: "acme/sdk", skillId, name: skillId, installs: 900 };
      const skillDocId = await ctx.db.insert("skills", {
        ...row,
        leaderboard: "all-time",
        lastSynced: 0,
      });
      await ctx.db.insert("skillSummaries", {
        ...row,
        skillDocId,
        isDelisted: false,
        lastSeenInApi: 0,
        curatedOwner: "acme",
        hasSkillMdUrl: true,
        ...more,
      });
    });
  await add("never-ranked", {});
  // It keeps its rank after it drops off the list. Until Dec 2026 that kept it out.
  await add("ranked-once", { installRank: 5000 });
  await add("broken", { hasContentFetchError: true });
  await add("not-official", { curatedOwner: undefined });
  const { items } = await t.query(
    internal.curatedRefresh.listCuratedToRefresh,
    {},
  );
  expect(items.map((s) => s.skillId).sort()).toEqual([
    "never-ranked",
    "ranked-once",
  ]);
});

test("a run of several pages clears the listing pages once, at its end", async () => {
  const t = makeTest();
  await t.run(async (ctx) => {
    for (let i = 0; i < 250; i++) {
      const row = { source: "a/a", skillId: `s${i}`, name: "s", installs: 1 };
      const skillDocId = await ctx.db.insert("skills", {
        ...row,
        leaderboard: "curated",
        lastSynced: 0,
      });
      await ctx.db.insert("skillSummaries", {
        ...row,
        skillDocId,
        isDelisted: false,
        lastSeenInApi: 0,
        curatedOwner: "a",
        hasSkillMdUrl: true,
      });
    }
  });
  // Only the first page refreshes anything, and the second is cut off once.
  vi.mocked(drainRefreshBatch)
    .mockResolvedValue({ refreshed: 0, gone: 0 })
    .mockResolvedValueOnce({ refreshed: 100, gone: 0 })
    .mockResolvedValueOnce({ refreshed: 0, gone: 0, rateLimitedAfter: 1 });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    await t.action(internal.curatedRefresh.refreshCuratedSkills, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  } finally {
    vi.useRealTimers();
  }
  expect(drainRefreshBatch).toHaveBeenCalledTimes(4);
  expect(revalidateSiteTag).toHaveBeenCalledTimes(1);
});

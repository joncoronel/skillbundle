/** Which official skills get their count looked up (convex/curatedRefresh.ts). */
import { expect, test } from "vitest";
import { internal } from "../convex/_generated/api";
import { makeTest } from "./_setup";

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

/**
 * DELETE WITH convex/addedByRepair.ts (plans/011-remove-accounts.md).
 */
import { expect, test } from "vitest";
import { internal } from "../convex/_generated/api";
import { makeTest } from "./_setup";

test("marks public adds, then deletes the accounts, and is safe to re-run", async () => {
  const t = makeTest();
  await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: "U", externalId: "u" });
    const row = {
      name: "s",
      installs: 0,
      leaderboard: "manual",
      lastSynced: 0,
    };
    await ctx.db.insert("skills", {
      ...row,
      source: "a/b",
      skillId: "added",
      addedBy: userId,
    });
    await ctx.db.insert("skills", { ...row, source: "a/b", skillId: "synced" });
    await ctx.db.insert("bundles", {
      userId,
      name: "b",
      urlId: "b",
      skills: [],
      isPublic: false,
      createdAt: 0,
      updatedAt: 0,
    });
  });

  // Deleting the user first would leave a skill pointing at nothing.
  await expect(
    t.mutation(internal.addedByRepair.deleteAccounts, {}),
  ).rejects.toThrow(/markPublicAdds first/);

  expect(await t.mutation(internal.addedByRepair.markPublicAdds, {})).toEqual({
    marked: 1,
    more: false,
  });
  expect(await t.mutation(internal.addedByRepair.deleteAccounts, {})).toEqual({
    deleted: 2,
  });
  const skills = await t.run((ctx) => ctx.db.query("skills").collect());
  expect(skills.map((s) => [s.skillId, s.publicAdd, s.addedBy])).toEqual([
    ["added", true, undefined],
    ["synced", undefined, undefined],
  ]);

  expect(
    (await t.mutation(internal.addedByRepair.markPublicAdds, {})).marked,
  ).toBe(0);
  expect(
    (await t.mutation(internal.addedByRepair.deleteAccounts, {})).deleted,
  ).toBe(0);
});

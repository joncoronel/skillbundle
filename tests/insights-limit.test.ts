/**
 * `skills.getInsights` with `limit`: the skill page's record card reads it on
 * every page view (src/hooks/use-live-insights.ts), so it asks for only
 * the latest snapshots. They must still come back oldest first, which the week
 * window and sparkline assume.
 */
import { test, expect } from "vitest";
import { api } from "../convex/_generated/api";
import { appDay } from "../convex/lib/appDay";
import { makeTest } from "./_setup";

test("limit returns the latest snapshots, oldest first", async () => {
  const t = makeTest();
  const days = Array.from({ length: 40 }, (_, i) =>
    appDay(Date.now() - (39 - i) * 86_400_000),
  );
  await t.run(async (ctx) => {
    const skillDocId = await ctx.db.insert("skills", {
      source: "owner/repo",
      skillId: "s",
      name: "s",
      installs: 140,
      leaderboard: "alltime",
      lastSynced: 0,
    });
    await ctx.db.insert("skillSummaries", {
      source: "owner/repo",
      skillId: "s",
      name: "s",
      installs: 140,
      skillDocId,
      isDelisted: false,
      lastSeenInApi: 0,
    });
    for (const [i, day] of days.entries()) {
      await ctx.db.insert("skillSnapshots", {
        skillDocId,
        day,
        installs: 100 + i,
      });
    }
  });

  const recent = await t.query(api.skills.getInsights, {
    source: "owner/repo",
    skillId: "s",
    limit: 30,
  });
  expect(recent.snapshots.map((s) => s.day)).toEqual(days.slice(-30));
  expect(recent.installs).toBe(140);

  const full = await t.query(api.skills.getInsights, {
    source: "owner/repo",
    skillId: "s",
  });
  expect(full.snapshots).toHaveLength(40);
});

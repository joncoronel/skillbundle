/**
 * Coverage for the version-archive read API (convex/skillVersions.ts).
 *
 * Three behaviours here are judgement calls rather than mechanics, and those are
 * what these tests pin:
 *
 *   - **Audit regression is directional.** `pass → fail` deserves prominence;
 *     `fail → pass` is good news wearing the same shape. A boolean that fired on
 *     "different" instead of "worse" would put an alarm on every fix.
 *   - **A skill in two bundles reports once**, against whichever bundle has gone
 *     unread longest, so the feed reflects the worst case rather than an
 *     arbitrary one.
 *   - **The feed only shows what it can render.** A skill can be counted as
 *     unread (the mirrored timestamp moved) while having no archived version to
 *     diff — it changed before archiving existed. Count and feed are allowed to
 *     disagree, and the feed is the one that must stay honest.
 */
import { test, expect, describe } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { makeTest } from "./_setup";

type TestHandle = ReturnType<typeof makeTest>;
/**
 * `withIdentity` returns a narrower handle than `makeTest` — it drops
 * `withIdentity` and `registerComponent` — so a helper taking an authenticated
 * caller must be typed against that, not against TestHandle.
 */

const HOUR = 60 * 60 * 1000;
const SOURCE = "owner/repo";

async function seedSkill(t: TestHandle, skillId: string) {
  return await t.run(async (ctx) => {
    const skillDocId = await ctx.db.insert("skills", {
      source: SOURCE,
      skillId,
      name: skillId,
      installs: 100,
      leaderboard: "alltime",
      lastSynced: Date.now(),
    });
    await ctx.db.insert("skillSummaries", {
      source: SOURCE,
      skillId,
      name: skillId,
      installs: 100,
      skillDocId,
      isDelisted: false,
      lastSeenInApi: Date.now(),
    });
    return skillDocId;
  });
}

async function addVersion(
  t: TestHandle,
  skillDocId: Id<"skills">,
  skillId: string,
  opts: {
    changedAt: number;
    raw?: string;
    syncHash?: string;
    frontmatterVersion?: string;
    descriptionChanged?: boolean;
    isBaseline?: boolean;
  },
) {
  return await t.run(async (ctx) => {
    const raw = opts.raw ?? `---\nname: ${skillId}\n---\nbody`;
    const rawStorageId = await ctx.storage.store(
      new Blob([raw], { type: "text/markdown" }),
    );
    return await ctx.db.insert("skillVersions", {
      skillDocId,
      source: SOURCE,
      skillId,
      changedAt: opts.changedAt,
      syncHash: opts.syncHash ?? `hash-${opts.changedAt}`,
      rawStorageId,
      rawBytes: raw.length,
      frontmatterVersion: opts.frontmatterVersion,
      descriptionChanged: opts.descriptionChanged ?? false,
      contentChanged: true,
      isBaseline: opts.isBaseline ?? false,
    });
  });
}

// ---------------------------------------------------------------------------

describe("listForSkill", () => {
  test("returns versions newest first, with a fetchable content URL", async () => {
    const t = makeTest();
    const skillDocId = await seedSkill(t, "skill-a");
    const now = Date.now();
    await addVersion(t, skillDocId, "skill-a", {
      changedAt: now - 5 * HOUR,
      frontmatterVersion: "1.0.0",
      isBaseline: true,
    });
    await addVersion(t, skillDocId, "skill-a", {
      changedAt: now - 1 * HOUR,
      frontmatterVersion: "2.0.0",
    });

    const rows = await t.query(api.skillVersions.listForSkill, {
      source: SOURCE,
      skillId: "skill-a",
    });

    expect(rows).toHaveLength(2);
    expect(rows[0].frontmatterVersion).toBe("2.0.0");
    expect(rows[1].isBaseline).toBe(true);
    // Content is never inlined — queries can't read storage bytes, and routing
    // 15 KB per version through a function would be the wrong shape anyway.
    expect(rows[0].contentUrl).toBeTruthy();
  });

  test("an unknown skill is empty, not an error", async () => {
    const t = makeTest();
    expect(
      await t.query(api.skillVersions.listForSkill, {
        source: SOURCE,
        skillId: "nope",
      }),
    ).toEqual([]);
  });

  test("a known skill with no recorded changes is empty", async () => {
    const t = makeTest();
    await seedSkill(t, "skill-a");

    // Expected for most of the catalog: archiving began Aug 2026, so a skill
    // that hasn't moved since has no rows. The UI must say "no changes recorded"
    // rather than implying none ever happened.
    expect(
      await t.query(api.skillVersions.listForSkill, {
        source: SOURCE,
        skillId: "skill-a",
      }),
    ).toEqual([]);
  });

  test("honours a limit", async () => {
    const t = makeTest();
    const skillDocId = await seedSkill(t, "skill-a");
    const now = Date.now();
    for (let i = 0; i < 5; i++) {
      await addVersion(t, skillDocId, "skill-a", { changedAt: now - i * HOUR });
    }

    const rows = await t.query(api.skillVersions.listForSkill, {
      source: SOURCE,
      skillId: "skill-a",
      limit: 2,
    });
    expect(rows).toHaveLength(2);
  });
});

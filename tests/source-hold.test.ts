/**
 * The new-source hold (convex/lib/sourceHold.ts) and the skill page's
 * "a more popular skill has this name" line (convex/duplicates.ts).
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { HOLD_DAYS, HOLD_MIN_INSTALLS } from "../convex/lib/sourceHold";
import { makeTest } from "./_setup";

type T = ReturnType<typeof makeTest>;
const DAY = 86_400_000;
const NEW = "stranger/skills";

beforeEach(() => {
  // Only Date, so convex-test's own async machinery is untouched.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-01T06:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

const later = (days: number) => vi.setSystemTime(Date.now() + days * DAY);

const sync = (
  t: T,
  skills: Array<[source: string, skillId: string, installs: number]>,
  leaderboard = "all-time",
) =>
  t.mutation(internal.skills.upsertSkillsBatch, {
    leaderboard,
    skills: skills.map(([source, skillId, installs]) => ({
      source,
      skillId,
      name: skillId,
      installs,
      isDuplicate: false,
    })),
  });

const listed = (t: T) =>
  t.run(async (ctx) =>
    (await ctx.db.query("skillSummaries").collect())
      .map((s) => `${s.source}/${s.skillId}`)
      .sort(),
  );

const holds = (t: T) =>
  t.run(async (ctx) =>
    (await ctx.db.query("heldSources").collect()).map((h) => [
      h.source,
      h.status,
    ]),
  );

/** A catalog that has been running long enough for "new" to mean something. */
async function established() {
  const t = makeTest();
  await sync(t, [["known/skills", "a", 5000]]);
  later(2);
  return t;
}

test("a new source that arrives popular is held, along with its smaller skills", async () => {
  const t = await established();
  await sync(t, [
    [NEW, "big", HOLD_MIN_INSTALLS],
    [NEW, "small", 3],
  ]);
  expect(await listed(t)).toEqual(["known/skills/a"]);
  expect(await holds(t)).toEqual([[NEW, "held"]]);
});

test("small new sources, known sources and curated ones are listed as usual", async () => {
  const t = await established();
  await sync(t, [
    [NEW, "a", HOLD_MIN_INSTALLS - 1],
    ["known/skills", "b", 90_000],
  ]);
  await sync(t, [["official/skills", "a", 90_000]], "curated");
  expect(await listed(t)).toEqual([
    "known/skills/a",
    "known/skills/b",
    "official/skills/a",
    `${NEW}/a`,
  ]);
  expect(await holds(t)).toEqual([]);
});

test("a catalog being filled for the first time holds nothing", async () => {
  const t = makeTest();
  await sync(t, [
    ["one/skills", "a", 9000],
    ["two/skills", "a", 8000],
  ]);
  expect(await listed(t)).toHaveLength(2);
});

test(`a hold ends by itself after ${HOLD_DAYS} days if the source is still listed`, async () => {
  const t = await established();
  await sync(t, [[NEW, "a", 9000]]);
  later(HOLD_DAYS - 1);
  await sync(t, [[NEW, "a", 9000]]);
  expect(await listed(t)).not.toContain(`${NEW}/a`);
  later(1);
  await sync(t, [[NEW, "a", 9000]]);
  expect(await listed(t)).toContain(`${NEW}/a`);
});

test("a decision is final: approved is listed next sync, rejected never", async () => {
  const t = await established();
  await sync(t, [
    ["good/skills", "a", 9000],
    ["bad/skills", "a", 9000],
  ]);
  await t.run(async (ctx) => {
    for (const row of await ctx.db.query("heldSources").collect()) {
      await ctx.db.patch(row._id, {
        status: row.source === "good/skills" ? "approved" : "rejected",
      });
    }
  });
  later(HOLD_DAYS + 10);
  await sync(t, [
    ["good/skills", "a", 9000],
    ["bad/skills", "a", 9000],
  ]);
  expect(await listed(t)).toEqual(["good/skills/a", "known/skills/a"]);
});

test("reviewing holds is admin-only", async () => {
  const t = await established();
  await sync(t, [[NEW, "a", 9000]]);
  const stranger = t.withIdentity({
    subject: "u",
    email: "someone@example.com",
    emailVerified: true,
  });
  await expect(stranger.query(api.heldSources.listHeld, {})).rejects.toThrow();
  await expect(
    stranger.mutation(api.heldSources.decide, { source: NEW, approve: true }),
  ).rejects.toThrow();
  expect(await holds(t)).toEqual([[NEW, "held"]]);
});

const namesake = async (t: T, source: string, skillId = "x") =>
  (await t.query(api.duplicates.getSkillCopies, { source, skillId }))
    .popularNamesake?.source ?? null;

test("a skill points at a much more installed one with its name, never the reverse", async () => {
  const t = makeTest();
  await sync(t, [
    ["big/skills", "x", 10_000],
    ["copy/skills", "x", 5_000],
    ["rival/skills", "x", 5_001],
    ["big/other", "x", 10],
    ["copy/skills", "unique", 10],
  ]);
  expect(await namesake(t, "copy/skills")).toBe("big/skills");
  expect(await namesake(t, "big/skills")).toBeNull();
  expect(await namesake(t, "rival/skills")).toBeNull(); // under twice as many
  expect(await namesake(t, "big/other")).toBeNull(); // same publisher
  expect(await namesake(t, "copy/skills", "unique")).toBeNull();
});

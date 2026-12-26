/**
 * The new-source hold (convex/lib/sourceHold.ts) and the skill page's
 * "a more popular skill has this name" line (convex/duplicates.ts).
 */
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { LEADERBOARD_COUP_REPOS } from "../convex/lib/blockedRepos";
import { HOLD_DAYS, HOLD_MIN_INSTALLS } from "../convex/lib/sourceHold";
import {
  getSkillDetail,
  SkillsApiNotFoundError,
} from "../convex/lib/skillsApi";
import { fetchRepoMetadata, resolveRepoIdentity } from "../convex/lib/github";
import { makeTest } from "./_setup";

vi.mock("../convex/lib/github", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../convex/lib/github")>()),
  resolveRepoIdentity: vi.fn(),
  fetchRepoMetadata: vi.fn(),
  fetchRepoTree: vi.fn(async () => null),
  fetchRawText: vi.fn(async () => null),
}));

vi.mock("../convex/lib/skillsApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../convex/lib/skillsApi")>()),
  getSkillDetail: vi.fn(),
}));
vi.mock("../convex/lib/skillsAuth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../convex/lib/skillsAuth")>()),
  loadSkillsAuth: vi.fn(async () => ({})),
}));

const ADMIN = "admin@example.com";
beforeAll(() => {
  // Read once, when devStats.ts first loads.
  process.env.ADMIN_EMAILS = ADMIN;
});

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
  await decide(t, "good/skills", "approved");
  await decide(t, "bad/skills", "rejected");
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
    stranger.mutation(api.heldSources.decide, {
      source: NEW,
      decision: "approved",
    }),
  ).rejects.toThrow();
  expect(await holds(t)).toEqual([[NEW, "held"]]);
});

const asAdmin = (t: T) =>
  t.withIdentity({ subject: "admin", email: ADMIN, emailVerified: true });
const decide = (
  t: T,
  source: string,
  decision: "approved" | "rejected" | "held",
) => asAdmin(t).mutation(api.heldSources.decide, { source, decision });

test("undo puts a source back in the review list, and expired holds leave it", async () => {
  const t = await established();
  await sync(t, [[NEW, "a", 9000]]);
  const waiting = async () =>
    (await asAdmin(t).query(api.heldSources.listHeld, {})).sources.map(
      (s) => s.source,
    );
  expect(await waiting()).toEqual([NEW]);
  await decide(t, NEW, "rejected");
  expect(await waiting()).toEqual([]);
  await decide(t, NEW, "held");
  expect(await waiting()).toEqual([NEW]);
  later(HOLD_DAYS + 1);
  expect(await waiting()).toEqual([]);
});

test("an admin can add from a held source: they have looked at it", async () => {
  const t = await established();
  await sync(t, [[NEW, "a", 9000]]);
  vi.mocked(getSkillDetail).mockRejectedValue(
    new SkillsApiNotFoundError("404"),
  );
  vi.mocked(fetchRepoMetadata).mockResolvedValue({
    fullName: "Stranger/Skills",
    defaultBranch: "main",
    description: null,
    topics: [],
    private: false,
  });
  // As far as the (mocked, unreadable) file list.
  expect(
    await asAdmin(t).action(api.githubOnly.previewGitHubSkill, {
      input: `${NEW}/a`,
    }),
  ).toEqual({ status: "tree_unavailable" });
});

/** The mark on a row from the old public add page, before and after
 *  convex/addedByRepair.ts. */
async function publicMark(t: T, mark: "addedBy" | "publicAdd") {
  return mark === "publicAdd"
    ? { publicAdd: true }
    : {
        addedBy: await t.run((ctx) =>
          ctx.db.insert("users", { name: "U", externalId: "user_1" }),
        ),
      };
}

for (const mark of ["publicAdd", "addedBy"] as const) {
  test(`a small public add (${mark}) doesn't carry its source past the hold`, async () => {
    const t = await established();
    const added = await publicMark(t, mark);
    await t.run(async (ctx) => {
      const row = { source: NEW, skillId: "small", name: "small", installs: 3 };
      const skillDocId = await ctx.db.insert("skills", {
        ...row,
        leaderboard: "manual",
        lastSynced: 0,
        ...added,
      });
      await ctx.db.insert("skillSummaries", {
        ...row,
        skillDocId,
        isDelisted: false,
        lastSeenInApi: Date.now(),
      });
    });
    await sync(t, [[NEW, "big", 9000]]);
    expect(await listed(t)).not.toContain(`${NEW}/big`);
    expect(await holds(t)).toEqual([[NEW, "held"]]);
  });
}

test("a decision covers the source however it is capitalised", async () => {
  const t = await established();
  await sync(t, [[NEW, "a", 9000]]);
  await decide(t, "Stranger/Skills", "rejected");
  expect(await holds(t)).toEqual([[NEW, "rejected"]]);
  await sync(t, [["Stranger/Skills", "a", 9000]]);
  expect(await listed(t)).toEqual(["known/skills/a"]);
});

/** NEW turns out to be repo 7, which we have as `oldName`. */
async function heldRename(oldName: string, publicAdd = false) {
  const t = await established();
  await sync(t, [[NEW, "a", 9000]]);
  await t.run(async (ctx) => {
    const row = { source: oldName, skillId: "a", name: "a", installs: 9000 };
    const skillDocId = await ctx.db.insert("skills", {
      ...row,
      leaderboard: "all-time",
      lastSynced: 0,
      ...(publicAdd && { publicAdd }),
    });
    await ctx.db.insert("skillSummaries", {
      ...row,
      skillDocId,
      isDelisted: false,
      lastSeenInApi: Date.now(),
      githubRepoId: 7,
    });
  });
  vi.mocked(resolveRepoIdentity).mockResolvedValue({
    status: "ok",
    repoId: 7,
    liveName: "Stranger/Skills",
  });
  await t.action(internal.heldSources.releaseRenamed, {});
  return t;
}

test("a listed repo's new name is let in without review", async () => {
  const t = await heldRename("old-name/skills");
  expect(await holds(t)).toEqual([[NEW, "approved"]]);
  await sync(t, [[NEW, "a", 9000]]);
  expect(await listed(t)).toContain(`${NEW}/a`);
});

test("renaming a blocked repo, or one only a public add listed, doesn't let it in", async () => {
  const blocked = await heldRename(LEADERBOARD_COUP_REPOS[0]);
  expect(await holds(blocked)).toEqual([[NEW, "rejected"]]);
  const userAdded = await heldRename("old-name/skills", true);
  expect(await holds(userAdded)).toEqual([[NEW, "held"]]);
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

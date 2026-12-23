/**
 * The new-source hold (convex/lib/sourceHold.ts) and the skill page's
 * "a more popular skill has this name" line (convex/duplicates.ts).
 */
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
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

/** A signed-in user, with skills.sh answering for whatever they add. */
async function publicAdder(t: T, installs: number) {
  rateLimiterTest.register(t);
  await t.run((ctx) =>
    ctx.db.insert("users", { name: "U", externalId: "user_1" }),
  );
  vi.mocked(getSkillDetail).mockImplementation(
    async (_auth, source, slug) =>
      ({ source, slug, installs, files: [] }) as unknown as Awaited<
        ReturnType<typeof getSkillDetail>
      >,
  );
  return t.withIdentity({ subject: "user_1", emailVerified: true });
}

test("a public add of a popular new source is held, and told so", async () => {
  const t = await established();
  const user = await publicAdder(t, 9000);
  const input = `${NEW}/a`;
  await expect(
    user.action(api.skills.addSkillManuallyPublic, { input }),
  ).rejects.toThrow(/reviewing it/);
  expect(await holds(t)).toEqual([[NEW, "held"]]);

  // Neither GitHub-only path is a way around it.
  await expect(
    user.action(api.githubOnly.previewGitHubSkillPublic, { input }),
  ).rejects.toThrow(/reviewing it/);
  await expect(
    user.action(api.githubOnly.addSkillFromGitHubPublic, { input }),
  ).rejects.toThrow(/reviewing it/);

  await decide(t, NEW, "rejected");
  await expect(
    user.action(api.skills.addSkillManuallyPublic, { input }),
  ).rejects.toThrow(/won't be listed/);
  expect(await listed(t)).toEqual(["known/skills/a"]);
});

test("publicly adding one small skill doesn't carry the source past the hold", async () => {
  const t = await established();
  await t.run(async (ctx) => {
    const addedBy = await ctx.db.insert("users", {
      name: "U",
      externalId: "user_1",
    });
    const row = { source: NEW, skillId: "small", name: "small", installs: 3 };
    const skillDocId = await ctx.db.insert("skills", {
      ...row,
      leaderboard: "manual",
      lastSynced: 0,
      addedBy,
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

test("a decision covers the source however it is capitalised", async () => {
  const t = await established();
  await sync(t, [[NEW, "a", 9000]]);
  const user = await publicAdder(t, 9000);
  const input = "Stranger/Skills/unlisted";
  await decide(t, "Stranger/Skills", "rejected");
  expect(await holds(t)).toEqual([[NEW, "rejected"]]);
  await expect(
    user.action(api.githubOnly.addSkillFromGitHubPublic, { input }),
  ).rejects.toThrow(/won't be listed/);
  await sync(t, [["Stranger/Skills", "a", 9000]]);
  expect(await listed(t)).toEqual(["known/skills/a"]);
});

test("an old name that GitHub redirects to a held or rejected source is refused", async () => {
  const t = await established();
  await sync(t, [[NEW, "a", 9000]]);
  const user = await publicAdder(t, 0);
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
  const input = "old-name/skills/a";
  const add = () =>
    user.action(api.githubOnly.addSkillFromGitHubPublic, { input });
  await expect(add()).rejects.toThrow(/reviewing it/);
  await decide(t, NEW, "rejected");
  await expect(add()).rejects.toThrow(/won't be listed/);
  await expect(
    user.action(api.githubOnly.previewGitHubSkillPublic, { input }),
  ).rejects.toThrow(/won't be listed/);

  // An admin gets past the hold, as far as the (mocked, unreadable) file list.
  expect(
    await asAdmin(t).action(api.githubOnly.previewGitHubSkill, { input }),
  ).toEqual({ status: "tree_unavailable" });
});

/** NEW turns out to be repo 7, which we have as `oldName`. */
async function heldRename(oldName: string, addedByUser = false) {
  const t = await established();
  await sync(t, [[NEW, "a", 9000]]);
  await t.run(async (ctx) => {
    const addedBy = addedByUser
      ? await ctx.db.insert("users", { name: "U", externalId: "user_1" })
      : undefined;
    const row = { source: oldName, skillId: "a", name: "a", installs: 9000 };
    const skillDocId = await ctx.db.insert("skills", {
      ...row,
      leaderboard: "all-time",
      lastSynced: 0,
      addedBy,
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

test("renaming a blocked repo, or one only a user added, doesn't let it in", async () => {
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

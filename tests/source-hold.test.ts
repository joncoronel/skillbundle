/**
 * The new-source hold (convex/lib/sourceHold.ts) and the skill page's
 * "a more popular skill has this name" line (convex/duplicates.ts).
 */
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { LEADERBOARD_COUP_REPOS } from "../convex/lib/blockedRepos";
import {
  HOLD_DAYS,
  HOLD_MIN_INSTALLS,
  SAME_DAY_ACCOUNTS,
} from "../convex/lib/sourceHold";
import {
  getSkillDetail,
  SkillsApiNotFoundError,
} from "../convex/lib/skillsApi";
import {
  fetchAccountCreated,
  fetchRepoMetadata,
  resolveRepoIdentity,
} from "../convex/lib/github";
import { makeTest } from "./_setup";

vi.mock("../convex/lib/github", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../convex/lib/github")>()),
  resolveRepoIdentity: vi.fn(),
  fetchAccountCreated: vi.fn(),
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

test("small new sites, known sources and curated ones are listed as usual", async () => {
  const t = await established();
  await sync(t, [
    ["new.example.com", "a", HOLD_MIN_INSTALLS - 1],
    ["known/skills", "b", 90_000],
  ]);
  await sync(t, [["official/skills", "a", 90_000]], "curated");
  expect(await listed(t)).toEqual([
    "known/skills/a",
    "known/skills/b",
    "new.example.com/a",
    "official/skills/a",
  ]);
  expect(await holds(t)).toEqual([]);
});

/** What GitHub says about each account, by owner. Null is no answer. */
const github = (created: (owner: string) => string | null) => {
  vi.mocked(resolveRepoIdentity)
    .mockReset()
    .mockResolvedValue({ status: "not_found" });
  vi.mocked(fetchAccountCreated)
    .mockReset()
    .mockImplementation(async (owner) => {
      const answer = created(owner);
      if (answer === null) return { status: "unknown" };
      if (answer === "gone") return { status: "gone" };
      return { status: "ok", created: answer };
    });
};
const checkAccounts = (t: T) =>
  t.action(internal.heldSources.checkAccounts, {});
/** `n` new repos, each from its own account, with `installs` installs. */
const strangers = (n: number, installs = 90) =>
  Array.from({ length: n }, (_, i): [string, string, number] => [
    `stranger${i}/skills`,
    "a",
    installs,
  ]);

test("a small new repo is listed by the sync after its account is checked", async () => {
  const t = await established();
  github(() => "2020-05-05");
  await sync(t, [[NEW, "a", 90]]);
  expect(await listed(t)).toEqual(["known/skills/a"]);
  await checkAccounts(t);
  expect(fetchAccountCreated).toHaveBeenCalledWith("stranger");
  later(1);
  await sync(t, [[NEW, "a", 90]]);
  expect(await listed(t)).toContain(`${NEW}/a`);
});

test("small repos from accounts created on one day are held until an admin says otherwise", async () => {
  const t = await established();
  // What got in on Dec 26 2026, beside a real publisher.
  const wave = strangers(57);
  github((owner) => (owner === "real" ? "2019-01-01" : "2026-03-11"));
  await sync(t, [...wave, ["real/skills", "a", 40]]);
  await checkAccounts(t);
  later(HOLD_DAYS + 40);
  await sync(t, [...wave, ["real/skills", "a", 40]]);
  expect(await listed(t)).toEqual(["known/skills/a", "real/skills/a"]);

  // Still in the review list, past the days an ordinary hold lasts.
  const { sources } = await asAdmin(t).query(api.heldSources.listHeld, {});
  expect(sources).toHaveLength(57);
  expect(sources[0]).toMatchObject({
    sameDayBatch: true,
    accountCreated: "2026-03-11",
  });
  await decide(t, "stranger0/skills", "approved");
  await sync(t, wave);
  expect(await listed(t)).toContain("stranger0/skills/a");
});

test("accounts count together across syncs and sizes, but not across months", async () => {
  const t = await established();
  github(() => "2026-03-11");
  const all = strangers(SAME_DAY_ACCOUNTS);
  // One too few, two of them popular, on two days.
  await sync(t, [
    [all[0][0], "a", 9000],
    [all[1][0], "a", 9000],
  ]);
  await checkAccounts(t);
  later(1);
  await sync(t, all.slice(2, -1));
  await checkAccounts(t);
  expect((await holds(t)).map(([, s]) => s)).toEqual([
    "held",
    "held",
    ...Array(SAME_DAY_ACCOUNTS - 3).fill("approved"),
  ]);
  // The one that completes the batch.
  later(1);
  await sync(t, all.slice(-1));
  await checkAccounts(t);
  expect((await holds(t)).at(-1)?.[1]).toBe("held");

  later(31);
  await sync(t, [["late/skills", "a", 90]]);
  await checkAccounts(t);
  expect((await holds(t)).at(-1)).toEqual(["late/skills", "approved"]);
});

test("many repos from one account are not a batch", async () => {
  const t = await established();
  github(() => "2026-03-11");
  await sync(
    t,
    strangers(20).map(([, id], i) => [`prolific/repo${i}`, id, 90]),
  );
  await checkAccounts(t);
  expect(new Set((await holds(t)).map(([, s]) => s))).toEqual(
    new Set(["approved"]),
  );
});

test("a repo whose account is gone is held, and one GitHub can't answer for waits", async () => {
  const t = await established();
  github((owner) => (owner === "deleted" ? "gone" : null));
  await sync(t, [
    ["deleted/skills", "a", 90],
    ["unknown/skills", "a", 90],
  ]);
  await checkAccounts(t);
  expect(await holds(t)).toEqual([
    ["deleted/skills", "held"],
    ["unknown/skills", "unchecked"],
  ]);
  // Asked again the next day, and only about the one without an answer.
  github(() => "2020-05-05");
  await checkAccounts(t);
  expect(fetchAccountCreated).toHaveBeenCalledTimes(1);
  expect((await holds(t))[1]).toEqual(["unknown/skills", "approved"]);
});

test("a day waits while an unanswered account could still complete a batch", async () => {
  const t = await established();
  const wave = strangers(SAME_DAY_ACCOUNTS);
  // GitHub stops answering one short of a batch.
  github((owner) => (owner === "stranger0" ? null : "2026-03-11"));
  await sync(t, wave);
  await checkAccounts(t);
  expect(new Set((await holds(t)).map(([, s]) => s))).toEqual(
    new Set(["unchecked"]),
  );
  github(() => "2026-03-11");
  await checkAccounts(t);
  expect(new Set((await holds(t)).map(([, s]) => s))).toEqual(
    new Set(["held"]),
  );
});

test("a day that waited is let in once the missing account turns out unrelated", async () => {
  const t = await established();
  const wave = strangers(SAME_DAY_ACCOUNTS);
  github((owner) => (owner === "stranger0" ? null : "2026-03-11"));
  await sync(t, wave);
  await checkAccounts(t);
  github(() => "2015-01-01");
  await checkAccounts(t);
  expect(new Set((await holds(t)).map(([, s]) => s))).toEqual(
    new Set(["approved"]),
  );
});

test("a big batch doesn't push an ordinary hold out of the review list", async () => {
  const t = await established();
  github((owner) => (owner === "stranger" ? "2010-01-01" : "2026-03-11"));
  await sync(t, [[NEW, "a", 9000]]);
  later(1);
  await sync(t, strangers(250));
  await checkAccounts(t);
  const { sources, hasMore } = await asAdmin(t).query(
    api.heldSources.listHeld,
    {},
  );
  expect(sources[0]).toMatchObject({ source: NEW });
  expect(sources).toHaveLength(201);
  expect(hasMore).toBe(true);
  // Nor does it spend a daily repo lookup on every member.
  expect(await t.query(internal.heldSources.listWaitingRepos, {})).toEqual([
    NEW,
  ]);
});

test("the review names batch members that were let in earlier", async () => {
  const t = await established();
  github(() => "2026-03-11");
  const wave = strangers(SAME_DAY_ACCOUNTS);
  await sync(t, wave.slice(0, 1));
  await checkAccounts(t);
  later(1);
  await sync(t, wave.slice(1));
  await checkAccounts(t);
  const alreadyListed = async () =>
    (await asAdmin(t).query(api.heldSources.listHeld, {})).alreadyListed.map(
      (s) => s.source,
    );
  expect(await alreadyListed()).toEqual(["stranger0/skills"]);
  // Hiding the rest doesn't hide it, and approving one doesn't add it.
  for (const [source] of wave.slice(2)) await decide(t, source, "rejected");
  await decide(t, wave[1][0], "approved");
  expect(await alreadyListed()).toEqual(["stranger0/skills"]);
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

test("a small public add doesn't carry its source past the hold", async () => {
  const t = await established();
  await t.run(async (ctx) => {
    const row = { source: NEW, skillId: "small", name: "small", installs: 3 };
    const skillDocId = await ctx.db.insert("skills", {
      ...row,
      leaderboard: "manual",
      lastSynced: 0,
      publicAdd: true,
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

test("a blocked repo is refused under a new name with few installs too", async () => {
  const t = await heldRename(LEADERBOARD_COUP_REPOS[0]);
  github(() => "2020-05-05");
  vi.mocked(resolveRepoIdentity).mockResolvedValue({
    status: "ok",
    repoId: 7,
    liveName: "Second/Skills",
  });
  await sync(t, [["second/skills", "a", 90]]);
  await checkAccounts(t);
  expect((await holds(t)).at(-1)).toEqual(["second/skills", "rejected"]);
});

test("a batch is not let in for being a new name of a listed repo", async () => {
  const t = await established();
  github(() => "2026-03-11");
  await sync(t, [...strangers(SAME_DAY_ACCOUNTS)]);
  await checkAccounts(t);
  await t.run(async (ctx) => {
    const known = await ctx.db.query("skillSummaries").first();
    await ctx.db.patch(known!._id, { githubRepoId: 7 });
  });
  const released = await t.mutation(internal.heldSources.settleRenamed, {
    source: "stranger0/skills",
    repoId: 7,
  });
  expect(released).toBe(false);
  expect((await holds(t))[0]).toEqual(["stranger0/skills", "held"]);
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

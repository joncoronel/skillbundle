import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { LEADERBOARD_COUP_REPOS } from "../../convex/lib/blockedRepos";
import { HOLD_DAYS, SAME_DAY_ACCOUNTS } from "../../convex/lib/sourceHold";
import { checkAccounts } from "../src/check-accounts";
import { upsertSkills } from "../src/upsert-skills";

// Ported from tests/source-hold.test.ts.

const DAY = 86_400_000;
type Row = [source: string, installs: number];

let now: number;
beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  now = Date.parse("2027-01-01T06:00:00Z");
  // A catalog that has been running long enough for "new" to mean something.
  await sync([["known/skills", 5000]]);
  now += 2 * DAY;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const sync = (rows: Row[]) =>
  upsertSkills(
    env.DB,
    rows.map(([source, installs]) => ({
      source,
      skillId: "a",
      name: "a",
      installs,
      isDuplicate: false,
    })),
    { feed: "all-time", now },
  );
const all = async <T>(sql: string) =>
  (await env.DB.prepare(sql).all<T>()).results;
const listed = async () =>
  (await all<{ source: string }>("SELECT source FROM skills ORDER BY source"))
    .map((r) => r.source)
    .filter((s) => s !== "known/skills");
const statuses = async () =>
  Object.fromEntries(
    (
      await all<{ source: string; status: string }>(
        "SELECT source, status FROM held_sources",
      )
    ).map((r) => [r.source, r.status]),
  );
const distinct = async () => [...new Set(Object.values(await statuses()))];
const decide = (source: string, status: string) =>
  env.DB.prepare("UPDATE held_sources SET status = ? WHERE source = ?")
    .bind(status, source)
    .run();
const check = (mayApprove = true) => checkAccounts(env.DB, now, { mayApprove });

/** GitHub: when each account was created, "gone", or null for no answer. */
function github(
  created: (owner: string) => string | null,
  repo: (source: string) => Response = () =>
    new Response(null, { status: 404 }),
) {
  const fetched = vi.fn(async (url: string) => {
    const [, kind, owner, name] = new URL(url).pathname.split("/");
    if (kind === "repos") return repo(`${owner}/${name}`);
    const day = created(owner!);
    if (day === null) return new Response(null, { status: 403 });
    if (day === "gone") return new Response(null, { status: 404 });
    return Response.json({ created_at: `${day}T12:00:00Z` });
  });
  vi.stubGlobal("fetch", fetched);
  return fetched;
}
/** `n` new repos, each from its own account. */
const strangers = (n: number, installs = 90) =>
  Array.from({ length: n }, (_, i): Row => [`stranger${i}/skills`, installs]);

test("a small new repo is listed by the sync after its account is checked", async () => {
  github(() => "2020-05-05");
  await sync([["stranger/skills", 90]]);
  expect(await listed()).toEqual([]);
  expect(await check()).toEqual({
    checked: 1,
    unanswered: 0,
    renamedBlocked: 0,
    renamedListed: 0,
    batched: 0,
    approved: 1,
  });
  now += DAY;
  await sync([["stranger/skills", 90]]);
  expect(await listed()).toEqual(["stranger/skills"]);
});

test("small repos from accounts created on one day are held until an admin says otherwise", async () => {
  // What got in on Dec 26 2026, beside a real publisher.
  const page: Row[] = [...strangers(57), ["real/skills", 40]];
  github((owner) => (owner === "real" ? "2019-01-01" : "2026-03-11"));
  await sync(page);
  expect(await check()).toMatchObject({ batched: 57, approved: 1 });
  now += (HOLD_DAYS + 40) * DAY;
  await sync(page);
  expect(await listed()).toEqual(["real/skills"]);
  await decide("stranger0/skills", "approved");
  await sync(page);
  expect(await listed()).toEqual(["real/skills", "stranger0/skills"]);
});

test("accounts count together across syncs and sizes, but not across months", async () => {
  github(() => "2026-03-11");
  const sources = strangers(SAME_DAY_ACCOUNTS).map(([s]) => s);
  // One too few, two of them popular, on two days.
  await sync([
    [sources[0]!, 9000],
    [sources[1]!, 9000],
  ]);
  await check();
  now += DAY;
  await sync(sources.slice(2, -1).map((s) => [s, 90]));
  await check();
  expect(await statuses()).toMatchObject({
    [sources[0]!]: "held",
    [sources[2]!]: "approved",
  });
  // The one that completes the batch.
  now += DAY;
  await sync([[sources.at(-1)!, 90]]);
  await check();
  expect((await statuses())[sources.at(-1)!]).toBe("held");

  now += 31 * DAY;
  await sync([["late/skills", 90]]);
  await check();
  expect((await statuses())["late/skills"]).toBe("approved");
});

test("many repos from one account are not a batch", async () => {
  github(() => "2026-03-11");
  await sync(
    Array.from({ length: 20 }, (_, i): Row => [`prolific/repo${i}`, 90]),
  );
  await check();
  expect(await distinct()).toEqual(["approved"]);
});

test("a repo whose account is gone is held, and one GitHub can't answer for waits", async () => {
  github((owner) => (owner === "deleted" ? "gone" : null));
  await sync([
    ["deleted/skills", 90],
    ["unknown/skills", 90],
  ]);
  await check();
  expect(await statuses()).toEqual({
    "deleted/skills": "held",
    "unknown/skills": "unchecked",
  });
  // Asked again the next day, and only about the one without an answer.
  const fetched = github(() => "2020-05-05");
  await check();
  expect(fetched.mock.calls.map(([url]) => url)).toEqual([
    "https://api.github.com/users/unknown",
    "https://api.github.com/repos/unknown/skills",
  ]);
  expect((await statuses())["unknown/skills"]).toBe("approved");
});

test("a source GitHub never answers for is let in like any other hold", async () => {
  github(() => null);
  await sync([["unknown/skills", 90]]);
  await check();
  now += HOLD_DAYS * DAY;
  await sync([["unknown/skills", 90]]);
  expect(await listed()).toEqual(["unknown/skills"]);
});

test("a day waits while an unanswered account could still complete a batch", async () => {
  // GitHub stops answering one short of a batch.
  github((owner) => (owner === "stranger0" ? null : "2026-03-11"));
  await sync(strangers(SAME_DAY_ACCOUNTS));
  expect(await check()).toMatchObject({ unanswered: 1, approved: 0 });
  expect(await distinct()).toEqual(["unchecked"]);
  github(() => "2026-03-11");
  await check();
  expect(await distinct()).toEqual(["held"]);
});

test("a day that waited is let in once the missing account turns out unrelated", async () => {
  github((owner) => (owner === "stranger0" ? null : "2026-03-11"));
  await sync(strangers(SAME_DAY_ACCOUNTS));
  await check();
  github(() => "2015-01-01");
  await check();
  expect(await distinct()).toEqual(["approved"]);
});

test("nothing is let in on a day the list was cut short", async () => {
  github(() => "2026-03-11");
  const wave = strangers(SAME_DAY_ACCOUNTS);
  await sync(wave.slice(0, 2));
  expect(await check(false)).toMatchObject({ checked: 2, approved: 0 });
  // The rest of the batch, once the whole list is read.
  now += DAY;
  await sync(wave);
  expect(await check()).toMatchObject({ batched: SAME_DAY_ACCOUNTS });
  expect(await distinct()).toEqual(["held"]);
});

describe("a repo GitHub knows under another name", () => {
  const NEW = "stranger/skills";
  const have = (source: string, isPublicAdd = 0) =>
    env.DB.prepare(
      `INSERT INTO skills (source, skill_id, name, origin, created_at,
                           last_seen_at, is_public_add, github_repo_id)
       VALUES (?1, 'a', 'a', 'all-time', 0, 0, ?2, 7)`,
    )
      .bind(source, isPublicAdd)
      .run();
  const repo7 = () => Response.json({ id: 7, full_name: "Stranger/Skills" });

  test("is let in when we list the old name", async () => {
    await have("old-name/skills");
    const fetched = github(() => "2020-05-05", repo7);
    await sync([[NEW, 9000]]);
    expect(await check()).toMatchObject({ renamedListed: 1 });
    expect(await statuses()).toEqual({ [NEW]: "approved" });
    // Without the token GitHub allows 60 lookups an hour.
    const init = (fetched.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(init.headers).toMatchObject({ Authorization: "Bearer test-token" });
  });

  test("is let in once the old name gets its id, without asking GitHub again", async () => {
    github(() => "2020-05-05", repo7);
    await sync([[NEW, 9000]]);
    await check();
    expect(await statuses()).toEqual({ [NEW]: "held" });
    now += DAY;
    await have("old-name/skills");
    const fetched = github(() => null);
    await check();
    expect(await statuses()).toEqual({ [NEW]: "approved" });
    expect(fetched).not.toHaveBeenCalled();
  });

  test("is refused when the old name is blocked, even next to a good one", async () => {
    await have("old-name/skills");
    await have(LEADERBOARD_COUP_REPOS[0]!);
    github(() => "2020-05-05", repo7);
    await sync([[NEW, 9000]]);
    expect(await check()).toMatchObject({ renamedBlocked: 1 });
    expect(await statuses()).toEqual({ [NEW]: "rejected" });
  });

  test("is refused with few installs too, while one GitHub took down is let in", async () => {
    await have(LEADERBOARD_COUP_REPOS[0]!);
    github(
      () => "2020-05-05",
      (source) =>
        source === NEW ? repo7() : new Response(null, { status: 451 }),
    );
    await sync([
      [NEW, 90],
      ["dmca/skills", 90],
    ]);
    await check();
    expect(await statuses()).toEqual({
      [NEW]: "rejected",
      "dmca/skills": "approved",
    });
  });

  test("keeps waiting when only a public add listed it", async () => {
    await have("old-name/skills", 1);
    github(() => "2020-05-05", repo7);
    await sync([[NEW, 9000]]);
    await check();
    expect(await statuses()).toEqual({ [NEW]: "held" });
  });

  test("is not let in as part of a same-day batch", async () => {
    await have("old-name/skills");
    github(() => "2026-03-11", repo7);
    await sync(strangers(SAME_DAY_ACCOUNTS, 9000));
    expect(await check()).toMatchObject({ renamedListed: 0 });
    expect(await distinct()).toEqual(["held"]);
  });
});

test("an admin's decision made during the check stands", async () => {
  github(() => "2026-03-11");
  await sync(strangers(SAME_DAY_ACCOUNTS));
  const fetched = vi.mocked(fetch);
  const answer = fetched.getMockImplementation()!;
  let decided = false;
  fetched.mockImplementation(async (...args) => {
    if (!decided) {
      decided = true;
      await decide("stranger1/skills", "approved");
    }
    return answer(...args);
  });
  await check();
  expect((await statuses())["stranger1/skills"]).toBe("approved");
  expect((await statuses())["stranger2/skills"]).toBe("held");
});

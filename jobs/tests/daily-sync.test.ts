import { introspectWorkflowInstance } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { appDay } from "../../shared/appDay";
import { PAGE_SIZE, runTime, type SyncResult } from "../src/daily-sync";

const LAST_PAGE = 11;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** skills.sh with one skill a page. `fail` answers for a page instead, and
 *  `detail` for a skill looked up by itself. */
function skillsSh(
  fail: (page: number) => Response | null = () => null,
  detail: (path: string) => Response = () =>
    new Response(null, { status: 404 }),
) {
  const asked: number[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = new URL(input);
      if (!url.searchParams.has("page")) {
        if (url.host === "api.voyageai.com") {
          return Response.json({ data: [{ index: 0, embedding: [1] }] });
        }
        const answer = detail(url.pathname);
        // One official skill, which is on the list too.
        if (url.pathname.endsWith("/curated") && answer.status !== 401) {
          const skill = { slug: "skill-0", source: "example.com" };
          return Response.json({
            data: [
              { owner: "acme", skills: [{ ...skill, name: "S", installs: 1 }] },
            ],
          });
        }
        return answer.ok && url.pathname.includes("/audit/")
          ? Response.json({ audits: [] })
          : answer;
      }
      const page = Number(url.searchParams.get("page"));
      asked.push(page);
      return (
        fail(page) ??
        Response.json({
          data: [
            {
              slug: `skill-${page}`,
              name: `Skill ${page}`,
              source: "example.com",
              // Under the floor for a vector and categories.
              installs: 90 - page,
            },
          ],
          pagination: { page, hasMore: page < LAST_PAGE },
        })
      );
    }),
  );
  return asked;
}

async function runSync() {
  await using instance = await introspectWorkflowInstance(
    env.DAILY_SYNC,
    "sync",
  );
  await instance.modify(async (m) => {
    await m.disableSleeps();
    await m.disableRetryDelays();
  });
  await env.DAILY_SYNC.create({ id: "sync" });
  await instance.waitForStatus("complete");
  return (await instance.getOutput()) as SyncResult;
}

test("walks every page, and ranks carry on from one to the next", async () => {
  skillsSh();
  expect((await runSync()).walk).toMatchObject({ synced: 12, complete: true });
  const last = await env.DB.prepare(
    "SELECT count(*) AS n, max(install_rank) AS rank FROM skills",
  ).first();
  expect(last).toEqual({ n: 12, rank: LAST_PAGE * PAGE_SIZE + 1 });
});

test("a scheduled run counts for the day it was due, not the day it was queued", () => {
  const timestamp = new Date("2026-12-29T06:00:11Z");
  const scheduledTime = Date.parse("2026-12-30T06:00:00Z");
  const schedule = { cron: "0 6 * * *", scheduledTime };
  expect(appDay(runTime({ timestamp, schedule }))).toBe("2026-12-29");
  // Started by hand.
  expect(runTime({ timestamp })).toBe(timestamp.getTime());
});

const savedRun = async () =>
  JSON.parse(
    (await env.DB.prepare(
      "SELECT value FROM app_state WHERE key = 'daily-sync'",
    ).first<string>("value"))!,
  );

test("saves how it went", async () => {
  skillsSh();
  await runSync();
  const run = await savedRun();
  expect(run).toMatchObject({
    id: "sync",
    end: { synced: 12, failed: expect.any(Array) },
  });
  expect(run.end.at).toBeGreaterThanOrEqual(run.startedAt);
});

test("leaves a newer run's record alone", async () => {
  const newer = { id: "newer", startedAt: Date.now() + 60_000 };
  await env.DB.prepare(
    "INSERT INTO app_state (key, value, updated_at) VALUES ('daily-sync', ?1, 0)",
  )
    .bind(JSON.stringify(newer))
    .run();
  skillsSh();
  await runSync();
  expect(await savedRun()).toEqual(newer);
});

test("a page that fails is tried again, and the walk carries on", async () => {
  let failures = 2;
  const asked = skillsSh((page) =>
    page === 1 && failures-- > 0 ? new Response("oops", { status: 500 }) : null,
  );
  expect((await runSync()).walk).toMatchObject({ synced: 12, complete: true });
  // Only the failed page again, not the ones before it.
  expect(asked.slice(0, 5)).toEqual([0, 1, 1, 1, 2]);
});

test("a rate limit waits, then asks for the same page", async () => {
  let limited = true;
  const asked = skillsSh((page) => {
    if (page !== 3 || !limited) return null;
    limited = false;
    return new Response(null, { status: 429, headers: { "Retry-After": "9" } });
  });
  expect((await runSync()).walk).toMatchObject({ synced: 12, complete: true });
  expect(asked.slice(0, 6)).toEqual([0, 1, 2, 3, 3, 4]);
});

test("a rate limit that never lifts ends the walk instead of running for days", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const asked = skillsSh((page) =>
    page === 2
      ? new Response(null, { status: 429, headers: { "Retry-After": "3600" } })
      : null,
  );
  expect((await runSync()).walk).toMatchObject({ synced: 2, complete: false });
  // Three hours of waiting, then one last try.
  expect(asked.filter((p) => p === 2)).toHaveLength(4);
  expect(String(error.mock.calls[0]?.[0])).toContain("GAVE UP at page 2");
});

test("a page that never works ends the walk and says so", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const asked = skillsSh((page) =>
    page === 4 ? new Response("oops", { status: 500 }) : null,
  );
  expect((await runSync()).walk).toMatchObject({ synced: 4, complete: false });
  expect(asked.filter((p) => p === 4)).toHaveLength(6);
  expect(String(error.mock.calls[0]?.[0])).toContain("GAVE UP at page 4");
});

test("a refused key is not tried again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const asked = skillsSh(() => new Response("no", { status: 401 }));
  expect((await runSync()).walk).toMatchObject({ synced: 0, complete: false });
  expect(asked).toEqual([0]);
});

/** A skill last seen `days` ago, which the walk's list doesn't have. */
const unseen = (skillId: string, days: number) =>
  env.DB.prepare(
    `INSERT INTO skills (source, skill_id, name, installs, origin, created_at,
                         last_seen_at, content_fetched_at)
     VALUES ('offlist.example', ?1, ?1, 40, 'all-time', 0, ?2, ?3)`,
  )
    .bind(skillId, Date.now() - days * 86_400_000, Date.now())
    .run();
const delistedIds = async () =>
  (
    await env.DB.prepare(
      "SELECT skill_id FROM skills WHERE is_delisted = 1 ORDER BY 1",
    ).all<{ skill_id: string }>()
  ).results.map((r) => r.skill_id);

test("a live skill off the list is refreshed, one gone for 30 days is delisted", async () => {
  await unseen("alive", 40);
  await unseen("dead", 40);
  await unseen("missing-lately", 20);
  skillsSh(undefined, (path) =>
    path.endsWith("/alive")
      ? Response.json({ installs: 55 })
      : new Response(null, { status: 404 }),
  );
  expect(await runSync()).toMatchObject({
    refresh: { refreshed: 1, gone: 2, failed: 0, complete: true },
    delisted: 1,
    failed: [],
  });
  expect(await delistedIds()).toEqual(["dead"]);
});

test("a refresh that waits on a rate limit loses no skill", async () => {
  for (const id of ["a", "b", "c"]) await unseen(id, 10);
  let limited = true;
  skillsSh(undefined, (path) => {
    if (path.endsWith("/b") && limited) {
      limited = false;
      return new Response(null, { status: 429 });
    }
    return Response.json({ installs: 55 });
  });
  const { refresh } = await runSync();
  expect(refresh).toMatchObject({ refreshed: 3, complete: true });
});

test("nothing is delisted on a day skills.sh can't be asked", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await unseen("alive", 40);
  skillsSh(undefined, () => new Response("no", { status: 401 }));
  expect(await runSync()).toMatchObject({
    walk: { complete: true },
    refresh: { complete: false },
    delisted: 0,
    // Every part that needs it says so.
    failed: ["official skills", "fetch from skills.sh", "refresh", "audits"],
  });
  expect(await delistedIds()).toEqual([]);
});

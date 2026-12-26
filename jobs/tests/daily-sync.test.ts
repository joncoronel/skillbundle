import { introspectWorkflowInstance } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { PAGE_SIZE, type SyncResult } from "../src/daily-sync";

const LAST_PAGE = 11;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** skills.sh with one skill a page. `fail` answers for a page instead. */
function skillsSh(fail: (page: number) => Response | null = () => null) {
  const asked: number[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const page = Number(new URL(input).searchParams.get("page"));
      asked.push(page);
      return (
        fail(page) ??
        Response.json({
          data: [
            {
              slug: `skill-${page}`,
              name: `Skill ${page}`,
              source: "example.com",
              installs: 1000 - page,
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
  expect(await runSync()).toMatchObject({ synced: 12, complete: true });
  const last = await env.DB.prepare(
    "SELECT count(*) AS n, max(install_rank) AS rank FROM skills",
  ).first();
  expect(last).toEqual({ n: 12, rank: LAST_PAGE * PAGE_SIZE + 1 });
});

test("a page that fails is tried again, and the walk carries on", async () => {
  let failures = 2;
  const asked = skillsSh((page) =>
    page === 1 && failures-- > 0 ? new Response("oops", { status: 500 }) : null,
  );
  expect(await runSync()).toMatchObject({ synced: 12, complete: true });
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
  expect(await runSync()).toMatchObject({ synced: 12, complete: true });
  expect(asked.slice(0, 6)).toEqual([0, 1, 2, 3, 3, 4]);
});

test("a rate limit that never lifts ends the walk instead of running for days", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const asked = skillsSh((page) =>
    page === 2
      ? new Response(null, { status: 429, headers: { "Retry-After": "3600" } })
      : null,
  );
  expect(await runSync()).toMatchObject({ synced: 2, complete: false });
  // Three hours of waiting, then one last try.
  expect(asked.filter((p) => p === 2)).toHaveLength(4);
  expect(String(error.mock.calls[0]?.[0])).toContain("GAVE UP at page 2");
});

test("a page that never works ends the walk and says so", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const asked = skillsSh((page) =>
    page === 4 ? new Response("oops", { status: 500 }) : null,
  );
  expect(await runSync()).toMatchObject({ synced: 4, complete: false });
  expect(asked.filter((p) => p === 4)).toHaveLength(6);
  expect(String(error.mock.calls[0]?.[0])).toContain("GAVE UP at page 4");
});

test("a refused key is not tried again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const asked = skillsSh(() => new Response("no", { status: 401 }));
  expect(await runSync()).toMatchObject({ synced: 0, complete: false });
  expect(asked).toEqual([0]);
});

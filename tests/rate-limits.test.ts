/**
 * The rate limits in convex/rateLimits.ts: per visitor, rolled back together,
 * and pruned within a week.
 */
import { vi, test, expect, afterEach, beforeEach } from "vitest";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { internal } from "../convex/_generated/api";
import { ANON_DAILY_ANALYSES } from "../src/lib/repo-match";
import { makeTest } from "./_setup";

beforeEach(() => {
  // Fake only Date so convex-test's internal async machinery is untouched.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-07-22T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

function setup() {
  const t = makeTest();
  rateLimiterTest.register(t);
  return t;
}

type LimitName = "repoAnalysis" | "repoAnalysisDaily";

/** Run `names` for one visitor until refused. Returns the 1-based index. */
async function untilRefused(
  t: ReturnType<typeof makeTest>,
  names: LimitName[],
  key: string,
  max = 50,
): Promise<{ at: number; data: unknown } | null> {
  for (let i = 1; i <= max; i++) {
    try {
      await t.mutation(internal.rateLimits.enforce, {
        checks: names.map((name) => ({ name, key })),
      });
    } catch (err) {
      return { at: i, data: (err as { data?: unknown }).data };
    }
  }
  return null;
}

test("a machine-speed burst is refused, then refills", async () => {
  const t = setup();
  const refusal = await untilRefused(t, ["repoAnalysis"], "script");
  expect(refusal?.at).toBe(11);
  expect(refusal?.data).toMatchObject({
    code: "rate_limited",
    message: expect.stringContaining("Wait a minute"),
  });

  // 10 a minute refills one every 6 seconds.
  vi.setSystemTime(Date.now() + 6_000);
  expect(await untilRefused(t, ["repoAnalysis"], "script", 1)).toBeNull();
});

test("limits are per visitor: one at its limit doesn't affect another", async () => {
  const t = setup();
  expect((await untilRefused(t, ["repoAnalysis"], "a"))?.at).toBe(11);
  expect(await untilRefused(t, ["repoAnalysis"], "b", 10)).toBeNull();
});

test("a refusal rolls back the checks that passed before it", async () => {
  const t = setup();
  // Spend the daily budget, which the per-minute limit is checked ahead of.
  await untilRefused(t, ["repoAnalysisDaily"], "v");

  // Each call passes the per-minute check, then fails the daily one. Without
  // the rollback, ten of them would spend the per-minute limit.
  for (let i = 0; i < 15; i++) {
    expect(
      (await untilRefused(t, ["repoAnalysis", "repoAnalysisDaily"], "v"))?.at,
    ).toBe(1);
  }
  expect((await untilRefused(t, ["repoAnalysis"], "v"))?.at).toBe(11);
});

// The privacy page promises the hashed visitor IPs are deleted within a week.
test("pruneStale deletes counters first created over a week ago", async () => {
  const t = setup();
  const DAY = 24 * 60 * 60 * 1000;
  const allowance = { name: "repoAnalysisAnonymous" as const, key: "v" };
  const spendAll = async () => {
    for (let i = 0; i < ANON_DAILY_ANALYSES; i++) {
      await t.mutation(internal.rateLimits.enforce, { checks: [allowance] });
    }
  };

  // Created now, still in use and spent eight days later.
  await spendAll();
  vi.setSystemTime(Date.now() + 8 * DAY);
  await spendAll();
  expect((await t.query(internal.rateLimits.peek, allowance)).ok).toBe(false);

  // The row is over a week old, so it goes, and the visitor starts fresh.
  await t.mutation(internal.rateLimits.pruneStale, {});
  expect((await t.query(internal.rateLimits.peek, allowance)).ok).toBe(true);
});

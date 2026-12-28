import { env } from "cloudflare:workers";
import { beforeEach, expect, test, vi } from "vitest";
import { handleAdmin } from "../../src/server/admin/api";
import {
  decideHeldSource,
  getAdminOverview,
  type SyncRuns,
} from "../../src/server/d1/admin";
import { upsertSkills } from "../src/upsert-skills";

// The admin page's reads and actions. Who may use them: tests/admin-gate.test.ts.

let status: string;
const sync = {
  create: vi.fn(),
  get: vi.fn<SyncRuns["get"]>(async () => ({
    status: async () => ({ status }),
  })),
};
beforeEach(() => {
  sync.create.mockReset();
  status = "running";
});

const DAY = 86_400_000;
const now = Date.parse("2027-01-20T12:00:00Z");
const overview = () => getAdminOverview(env.DB, sync, now);
const sources = (rows: { source: string }[]) => rows.map((r) => r.source);

async function hold(
  source: string,
  row: {
    status?: string;
    daysAgo?: number;
    created?: string;
    gone?: boolean;
    batch?: boolean;
  } = {},
) {
  await env.DB.prepare(
    `INSERT INTO held_sources (source, status, held_at, skill_id, installs,
       account_created, account_gone, same_day_batch)
     VALUES (?1, ?2, ?3, 'a', 700, ?4, ?5, ?6)`,
  )
    .bind(
      source,
      row.status ?? "held",
      now - (row.daysAgo ?? 1) * DAY,
      row.created ?? null,
      row.gone ? 1 : 0,
      row.batch ? 1 : 0,
    )
    .run();
}

test("lists what waits for a decision, and who got in before a batch was noticed", async () => {
  await hold("new/one");
  await hold("gone/one", { daysAgo: 2, gone: true });
  await hold("old/one", { daysAgo: 15 });
  await hold("seen/one", { status: "approved" });
  await hold("small/one", { status: "unchecked" });
  await hold("batch/one", { daysAgo: 40, created: "2026-03-11", batch: true });
  // Let in by itself, by an admin, too long ago, and on another day.
  const day = { status: "approved", created: "2026-03-11" };
  await hold("early/one", day);
  await hold("chosen/one", { ...day, batch: true });
  await hold("ancient/one", { ...day, daysAgo: 31 });
  await hold("other/one", { ...day, created: "2026-03-12" });

  const { held, alreadyListed, hasMore } = await overview();
  expect(sources(held)).toEqual(["new/one", "gone/one", "batch/one"]);
  expect(held[1]).toMatchObject({ accountGone: true, sameDayBatch: false });
  expect(held[2]).toMatchObject({
    accountCreated: "2026-03-11",
    sameDayBatch: true,
    skillId: "a",
    installs: 700,
    heldAt: now - 40 * DAY,
  });
  expect(sources(alreadyListed)).toEqual(["early/one"]);
  expect(hasMore).toBe(false);

  // Hiding the batch must not hide who got in. Approving it does.
  await decideHeldSource(env.DB, "batch/one", "rejected");
  expect(sources((await overview()).alreadyListed)).toEqual(["early/one"]);
  await decideHeldSource(env.DB, "batch/one", "rejected", { undo: true });
  await decideHeldSource(env.DB, "batch/one", "approved");
  expect((await overview()).alreadyListed).toEqual([]);
});

test("a decision can be undone", async () => {
  await hold("some/repo");
  const row = () =>
    env.DB.prepare("SELECT status, decided_at FROM held_sources").first();
  expect(await decideHeldSource(env.DB, "Some/Repo", "approved", { now })).toBe(
    true,
  );
  expect(await row()).toEqual({ status: "approved", decided_at: now });
  await decideHeldSource(env.DB, "some/repo", "approved", { undo: true });
  expect(await row()).toEqual({ status: "held", decided_at: null });
});

test("a page left open can't overrule what happened since", async () => {
  await hold("let/in", { status: "approved" });
  await hold("blocked/one", { status: "rejected" });
  const decide = (...args: [string, "approved" | "rejected", object?]) =>
    decideHeldSource(env.DB, ...args);
  expect(await decide("let/in", "rejected")).toBe(false);
  expect(await decide("blocked/one", "approved")).toBe(false);
  expect(await decide("blocked/one", "approved", { undo: true })).toBe(false);
  expect(await decide("no/one", "approved")).toBe(false);
  const { results } = await env.DB.prepare(
    "SELECT status FROM held_sources ORDER BY source",
  ).all();
  expect(results).toEqual([{ status: "rejected" }, { status: "approved" }]);
});

test("counts the catalog", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  expect((await overview()).health.skills).toBe(0);
  const names = ["ok", "error", "missing", "dropped", "left", "renamed"];
  await upsertSkills(
    env.DB,
    names.map((name) => ({
      source: "known/skills",
      skillId: name,
      name,
      installs: 5000,
      isDuplicate: false,
    })),
    { feed: "all-time", now },
  );
  await env.DB.batch(
    [
      `skill_md_url = 'https://x.test/a', needs_discovery = 0,
       needs_content_fetch = 0, needs_audit = 0, needs_tagging = 0,
       needs_embedding = 0`,
      "has_content_fetch_error = 1 WHERE skill_id = 'error'",
      `discovery_fail_count = 3, skill_md_url = '' WHERE skill_id = 'missing'`,
      "needs_tagging = 1, needs_discovery = 1 WHERE skill_id = 'ok'",
      `last_seen_at = ${now - 15 * DAY} WHERE skill_id <> 'ok'`,
      "is_delisted = 1, needs_audit = 1 WHERE skill_id = 'left'",
      "repo_live_name = 'other/skills' WHERE skill_id = 'renamed'",
    ].map((set) => env.DB.prepare(`UPDATE skills SET ${set}`)),
  );
  expect((await overview()).health).toEqual({
    skills: 6,
    listed: 5,
    delisted: 1,
    contentErrors: 1,
    waitingForFile: 1,
    noFile: 1,
    waitingForAudit: 0,
    waitingForCategories: 1,
    waitingForVector: 0,
    dropped: 1,
  });
});

const saveRun = (run: object) =>
  env.DB.prepare(
    `INSERT OR REPLACE INTO app_state (key, value, updated_at)
     VALUES ('daily-sync', ?1, 0)`,
  )
    .bind(JSON.stringify(run))
    .run();

test("says how the last sync went", async () => {
  const lastSync = async () => (await overview()).lastSync;
  expect(await lastSync()).toBeNull();
  await saveRun({ id: "a", startedAt: now - DAY / 24 });
  expect(await lastSync()).toMatchObject({ state: "running" });
  expect(sync.get).toHaveBeenCalledWith("a");
  status = "errored";
  expect(await lastSync()).toMatchObject({ state: "stopped" });

  // No answer from the Workflow: by its age.
  vi.spyOn(console, "warn").mockImplementation(() => {});
  sync.get.mockRejectedValueOnce(new Error("no answer"));
  expect(await lastSync()).toMatchObject({ state: "running" });
  await saveRun({ id: "a", startedAt: now - DAY });
  sync.get.mockRejectedValueOnce(new Error("no answer"));
  expect(await lastSync()).toMatchObject({ state: "stopped" });

  const end = { at: now, failed: ["walk"], synced: 9, refreshed: 2 };
  await saveRun({ id: "a", startedAt: now - DAY, end });
  expect(await lastSync()).toMatchObject({ state: "done", end });
});

const post = (action: string, body: unknown) =>
  handleAdmin(
    new Request(`http://localhost/dev/api/${action}`, {
      method: "POST",
      headers: { origin: "http://localhost" },
      body: JSON.stringify(body),
    }),
    { access: { team: "", audience: "" }, db: env.DB, sync, isLocal: true },
  );

test("the actions check what they are given", async () => {
  await hold("some/repo");
  const decide = async (body: unknown) => (await post("decide", body)).status;
  expect(await decide({ source: "some/repo", decision: "rejected" })).toBe(200);
  expect(await decide({ source: "some/repo", decision: "deleted" })).toBe(400);
  const undo = { source: "some/repo", decision: "rejected", undo: true };
  expect(await decide(undo)).toBe(200);
  expect(await decide(undo)).toBe(409);
  expect(await decide({ source: "some/repo", decision: "held" })).toBe(400);
  expect(await decide({ decision: "approved" })).toBe(400);
  expect(await decide(null)).toBe(400);
  expect(await decide({ source: "no/one", decision: "approved" })).toBe(409);
  expect((await post("nothing", {})).status).toBe(404);
});

test("starts a sync, unless one is running", async () => {
  expect((await post("sync", {})).status).toBe(200);
  expect(sync.create).toHaveBeenCalledWith({
    id: expect.stringMatching(/^manual-\d{12}$/),
  });
  await saveRun({ id: "a", startedAt: Date.now() - 1000 });
  expect((await post("sync", {})).status).toBe(409);
  expect(sync.create).toHaveBeenCalledTimes(1);

  vi.spyOn(console, "error").mockImplementation(() => {});
  status = "terminated";
  sync.create.mockRejectedValueOnce(new Error("already exists"));
  expect((await post("sync", {})).status).toBe(502);
});

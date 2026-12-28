/**
 * SYNC_PAUSED (convex/lib/syncPaused.ts): once the live site runs on Cloudflare, nothing
 * here may start a sync, change the live search index, or take an admin's decision that
 * wouldn't reach the site.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { makeTest } from "./_setup";

const ADMIN = { email: "admin@example.com", emailVerified: true };
const fetched = vi.fn(async () => new Response("no", { status: 500 }));

beforeEach(() => {
  vi.stubGlobal("fetch", fetched);
  vi.stubEnv("ADMIN_EMAILS", ADMIN.email);
  vi.stubEnv("CRONS_ENABLED", "true");
  vi.stubEnv("TYPESENSE_HOST", "search.test");
  vi.stubEnv("TYPESENSE_ADMIN_API_KEY", "key");
  vi.stubEnv("SYNC_PAUSED", "true");
  vi.resetModules();
});
afterEach(() => {
  fetched.mockClear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("changes and search updates are refused, and nothing is fetched", async () => {
  const t = makeTest();
  const admin = t.withIdentity(ADMIN);
  const refused = "no longer uses this database";
  await expect(admin.action(api.devStats.triggerSync, {})).rejects.toThrow(
    refused,
  );
  await expect(
    admin.mutation(api.heldSources.decide, {
      source: "a/b",
      decision: "rejected",
    }),
  ).rejects.toThrow(refused);
  await expect(
    admin.action(api.skills.addSkillManually, { input: "a/b/c" }),
  ).rejects.toThrow(refused);
  await expect(t.action(internal.blockedSources.purge, {})).rejects.toThrow(
    refused,
  );
  await expect(t.action(internal.typesense.syncCatalog, {})).rejects.toThrow(
    refused,
  );
  expect(fetched).not.toHaveBeenCalled();
  expect(
    await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect()),
  ).toEqual([]);
});

/**
 * The skill-page clear queue (convex/lib/pageRevalidation.ts) and its drain
 * (convex/pageRevalidation.ts), plus the writers whose job it is to queue.
 *
 * A writer that forgets to queue leaves its page stale for up to a week (the
 * weekly fallback), and nothing else would notice, so the main writers are
 * pinned here.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import { queueSkillPage } from "../convex/lib/pageRevalidation";
import { skillPageTag } from "../src/lib/cache-tags";
import { makeTest } from "./_setup";

const TAG = skillPageTag("owner/repo", "s");

async function seed(t: ReturnType<typeof makeTest>) {
  return await t.run(async (ctx) => {
    const skillDocId = await ctx.db.insert("skills", {
      source: "owner/repo",
      skillId: "s",
      name: "s",
      installs: 10,
      leaderboard: "alltime",
      lastSynced: 0,
      syncHash: "old",
      content: "old body",
      description: "old",
    });
    const summaryId = await ctx.db.insert("skillSummaries", {
      source: "owner/repo",
      skillId: "s",
      name: "s",
      installs: 10,
      skillDocId,
      isDelisted: false,
      lastSeenInApi: 0,
    });
    return { skillDocId, summaryId };
  });
}

const queued = (t: ReturnType<typeof makeTest>) =>
  t.run(async (ctx) =>
    (await ctx.db.query("pendingRevalidations").collect()).map((r) => r.tag),
  );

beforeEach(() => {
  delete process.env.SITE_REVALIDATE_URL;
  delete process.env.REVALIDATE_SECRET;
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.SITE_REVALIDATE_URL;
  delete process.env.REVALIDATE_SECRET;
});

test("a page queued twice is cleared once", async () => {
  const t = makeTest();
  await t.run(async (ctx) => {
    await queueSkillPage(ctx, "owner/repo", "s");
    await queueSkillPage(ctx, "owner/repo", "s");
  });
  expect(await queued(t)).toEqual([TAG]);
});

test("the drain keeps a batch the site rejected, and deletes it once accepted", async () => {
  const t = makeTest();
  await t.run((ctx) => queueSkillPage(ctx, "owner/repo", "s"));
  process.env.SITE_REVALIDATE_URL = "https://site.test/api/revalidate";
  process.env.REVALIDATE_SECRET = "secret";

  const fetchMock = vi.fn(async () => new Response("down", { status: 500 }));
  vi.stubGlobal("fetch", fetchMock);
  await t.action(internal.pageRevalidation.drain, {});
  expect(await queued(t)).toEqual([TAG]);

  fetchMock.mockImplementation(async () => new Response("{}", { status: 200 }));
  await t.action(internal.pageRevalidation.drain, {});
  expect(await queued(t)).toEqual([]);
  const body = JSON.parse(
    (fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit])[1]
      .body as string,
  );
  expect(body).toEqual({ tags: [TAG] });
});

test("outside production the drain just empties the queue", async () => {
  const t = makeTest();
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  await t.run((ctx) => queueSkillPage(ctx, "owner/repo", "s"));
  await t.action(internal.pageRevalidation.drain, {});
  expect(await queued(t)).toEqual([]);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("new content queues the page; an unchanged re-fetch does not", async () => {
  const t = makeTest();
  const { skillDocId } = await seed(t);

  await t.mutation(internal.skills.updateDescription, {
    skillId: skillDocId,
    content: "old body",
    skillMdUrl: "https://example.test/SKILL.md",
    syncHash: "old",
  });
  expect(await queued(t)).toEqual([]);

  await t.mutation(internal.skills.updateDescription, {
    skillId: skillDocId,
    content: "new body",
    skillMdUrl: "https://example.test/SKILL.md",
    syncHash: "new",
  });
  expect(await queued(t)).toEqual([TAG]);
});

test("delisting queues the page", async () => {
  const t = makeTest();
  const { summaryId } = await seed(t);
  await t.mutation(internal.skills.delistSkillsBatch, {
    entries: [{ summaryId, source: "owner/repo", skillId: "s" }],
  });
  expect(await queued(t)).toEqual([TAG]);
});

test("an audit re-stamp with the same verdict doesn't queue; a new verdict does", async () => {
  const t = makeTest();
  const { skillDocId } = await seed(t);
  const audit = (status: string, auditedAt: string) => ({
    skillDocId,
    source: "owner/repo",
    skillId: "s",
    audits: [{ provider: "p", slug: "p", status, summary: "ok", auditedAt }],
    worstStatus: status,
  });

  await t.mutation(
    internal.audits.writeAuditResult,
    audit("pass", "2026-12-01"),
  );
  await t.run(async (ctx) => {
    for (const r of await ctx.db.query("pendingRevalidations").collect()) {
      await ctx.db.delete(r._id);
    }
  });

  await t.mutation(
    internal.audits.writeAuditResult,
    audit("pass", "2026-12-02"),
  );
  expect(await queued(t)).toEqual([]);

  await t.mutation(
    internal.audits.writeAuditResult,
    audit("fail", "2026-12-03"),
  );
  expect(await queued(t)).toEqual([TAG]);
});

test("a sync that only moves installs doesn't queue; a rename does", async () => {
  const t = makeTest();
  await seed(t);
  const batch = (name: string, installs: number) =>
    t.mutation(internal.skills.upsertSkillsBatch, {
      skills: [
        {
          source: "owner/repo",
          skillId: "s",
          name,
          installs,
          isDuplicate: false,
        },
      ],
      leaderboard: "alltime",
    });

  await batch("s", 11);
  expect(await queued(t)).toEqual([]);

  await batch("renamed", 12);
  expect(await queued(t)).toEqual([TAG]);
});

// The writers below are each the only publisher of something a skill page
// shows. Without these, a writer that stopped queueing would leave its page
// stale for up to a week and nothing would notice.

test("a fetch-error flip queues the page; a repeat failure does not", async () => {
  const t = makeTest();
  const { skillDocId } = await seed(t);
  await t.mutation(internal.skills.markContentFetchFailed, {
    skillId: skillDocId,
  });
  expect(await queued(t)).toEqual([TAG]);

  await clearQueue(t);
  // The second failure clears the flag (re-discovery), which the page shows.
  await t.mutation(internal.skills.markContentFetchFailed, {
    skillId: skillDocId,
  });
  expect(await queued(t)).toEqual([TAG]);
});

test("a new skill row queues its page, so a cached 404 gets cleared", async () => {
  const t = makeTest();
  await t.mutation(internal.skills.upsertSkillsBatch, {
    skills: [
      {
        source: "owner/repo",
        skillId: "s",
        name: "s",
        installs: 1,
        isDuplicate: false,
      },
    ],
    leaderboard: "alltime",
  });
  expect(await queued(t)).toEqual([TAG]);
});

test("relisting a delisted skill queues its page", async () => {
  const t = makeTest();
  const { summaryId } = await seed(t);
  await t.mutation(internal.skills.delistSkillsBatch, {
    entries: [{ summaryId, source: "owner/repo", skillId: "s" }],
  });
  await clearQueue(t);
  await t.mutation(internal.skills.upsertSkillsBatch, {
    skills: [
      {
        source: "owner/repo",
        skillId: "s",
        name: "s",
        installs: 10,
        isDuplicate: false,
      },
    ],
    leaderboard: "alltime",
  });
  expect(await queued(t)).toEqual([TAG]);
});

test("seeding an added skill's content queues its page", async () => {
  const t = makeTest();
  await t.run(async (ctx) => {
    const skillDocId = await ctx.db.insert("skills", {
      source: "owner/repo",
      skillId: "s",
      name: "s",
      installs: 0,
      leaderboard: "manual",
      lastSynced: 0,
    });
    await ctx.db.insert("skillSummaries", {
      source: "owner/repo",
      skillId: "s",
      name: "s",
      installs: 0,
      skillDocId,
      isDelisted: false,
      lastSeenInApi: 0,
    });
  });
  await t.mutation(internal.skills.seedAddedSkillContent, {
    source: "owner/repo",
    skillId: "s",
    description: "d",
    content: "body",
  });
  expect(await queued(t)).toEqual([TAG]);
});

test("gaining the curated badge queues the page", async () => {
  const t = makeTest();
  await seed(t);
  await t.mutation(internal.curated.applyCuratedSetBatch, {
    entries: [{ source: "owner/repo", skillId: "s", owner: "owner" }],
  });
  expect(await queued(t)).toEqual([TAG]);
});

test("archiving a new version queues the page", async () => {
  const t = makeTest();
  const { skillDocId } = await seed(t);
  const rawStorageId = await t.run((ctx) =>
    ctx.storage.store(new Blob(["---\nname: s\n---\nbody"])),
  );
  await t.mutation(internal.skillVersions.recordSkillVersion, {
    skillDocId,
    rawStorageId,
    rawBytes: 20,
    syncHash: "new",
    previousSyncHash: "old",
    descriptionChanged: false,
    contentChanged: true,
  });
  expect(await queued(t)).toEqual([TAG]);
});

test("a page re-queued while its batch is in flight stays queued", async () => {
  const t = makeTest();
  await t.run((ctx) => queueSkillPage(ctx, "owner/repo", "s"));
  const [sent] = await t.query(internal.pageRevalidation.nextBatch, {
    limit: 10,
  });
  // The page changes again after the drain read it but before it deletes.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 1000);
  await t.run((ctx) => queueSkillPage(ctx, "owner/repo", "s"));
  vi.useRealTimers();
  await t.mutation(internal.pageRevalidation.deleteBatch, {
    sent: [{ _id: sent._id, queuedAt: sent.queuedAt }],
  });
  expect(await queued(t)).toEqual([TAG]);

  // Deleting with the current stamp does remove it.
  const [again] = await t.query(internal.pageRevalidation.nextBatch, {
    limit: 10,
  });
  await t.mutation(internal.pageRevalidation.deleteBatch, {
    sent: [{ _id: again._id, queuedAt: again.queuedAt }],
  });
  expect(await queued(t)).toEqual([]);
});

async function clearQueue(t: ReturnType<typeof makeTest>) {
  await t.run(async (ctx) => {
    for (const r of await ctx.db.query("pendingRevalidations").collect()) {
      await ctx.db.delete(r._id);
    }
  });
}

/**
 * Integration test: embedSkillsBatch.
 *
 * Pre-seeds skills flagged needsEmbedding=true, mocks the embeddings client
 * (no real Voyage AI calls), runs embedSkillsBatch, drains, and verifies:
 *   - skillEmbeddings rows inserted with the correct skillId reference
 *   - hasEmbedding flag set on skill + summary
 *   - needsEmbedding cleared
 *   - skillEmbeddingId back-reference written on the summary
 *
 * The embedding-too-long fallback path (per-skill retry, then minimal,
 * then mark-unembeddable) is its own pipeline branch with significant
 * complexity. Out of scope here — the happy path is what the daily cron
 * runs against the vast majority of skills.
 */
import { vi, test, expect, beforeEach } from "vitest";

beforeEach(() => {
  vi.clearAllMocks();
});
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { makeTest } from "./_setup";

vi.mock("../convex/lib/embeddings", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../convex/lib/embeddings")>();
  return {
    ...actual,
    embedTexts: vi.fn(),
  };
});

import { embedTexts, EMBEDDING_DIMENSIONS } from "../convex/lib/embeddings";

// Build a deterministic 512-dim vector. The actual values don't matter for
// what we're testing — only that the right shape lands in the DB.
function fakeVector(seed: number): number[] {
  return Array.from(
    { length: EMBEDDING_DIMENSIONS },
    (_, i) => Math.sin(seed * 0.1 + i) * 0.01,
  );
}

test("embedSkillsBatch writes embeddings + flips needsEmbedding=false", async () => {
  const t = makeTest();

  // Two skills flagged for embedding.
  const skillIds = await t.run(async (ctx) => {
    const ids: Id<"skills">[] = [];
    for (let i = 0; i < 2; i++) {
      const skillId = `skill-${i}`;
      const id = await ctx.db.insert("skills", {
        source: "example.com",
        skillId,
        name: `Skill ${i}`,
        description: `Description ${i}`,
        content: `Body content for skill ${i}`,
        installs: 1000,
        leaderboard: "all-time",
        lastSynced: Date.now(),
        needsEmbedding: true,
      });
      await ctx.db.insert("skillSummaries", {
        source: "example.com",
        skillId,
        name: `Skill ${i}`,
        installs: 1000,
        skillDocId: id,
        isDelisted: false,
        lastSeenInApi: Date.now(),
        needsEmbedding: true,
      });
      ids.push(id);
    }
    return ids;
  });

  // Mock returns one vector per input, in the same order.
  vi.mocked(embedTexts).mockImplementation(async (inputs) =>
    inputs.map((_, i) => fakeVector(i)),
  );

  await t.action(internal.skills.embedSkillsBatch, {});
  await t.finishInProgressScheduledFunctions();

  // Verify each skill has an embedding row + flags flipped.
  await t.run(async (ctx) => {
    for (const id of skillIds) {
      const embeddingRow = await ctx.db
        .query("skillEmbeddings")
        .withIndex("by_skillId", (q) => q.eq("skillId", id))
        .unique();
      expect(embeddingRow).not.toBeNull();
      expect(embeddingRow!.embedding).toHaveLength(EMBEDDING_DIMENSIONS);
      expect(embeddingRow!.isDelisted).toBe(false);

      const skill = await ctx.db.get(id);
      expect(skill!.needsEmbedding).toBe(false);
      // The summary should mirror the back-reference.
      const summary = await ctx.db
        .query("skillSummaries")
        .withIndex("by_skillDocId", (q) => q.eq("skillDocId", id))
        .unique();
      expect(summary!.hasEmbedding).toBe(true);
      expect(summary!.skillEmbeddingId).toBe(embeddingRow!._id);
      expect(summary!.embeddingMode).toBe("full");
    }
  });

  // Verify embedTexts was called once with both skills' inputs in one batch.
  expect(embedTexts).toHaveBeenCalledTimes(1);
});

test("a below-floor skill loses its old vector instead of being embedded", async () => {
  const t = makeTest();

  const { tail, curated } = await t.run(async (ctx) => {
    const seed = async (skillId: string, curatedOwner?: string) => {
      const id = await ctx.db.insert("skills", {
        source: "example.com",
        skillId,
        name: skillId,
        installs: 499,
        leaderboard: "all-time",
        lastSynced: Date.now(),
        needsEmbedding: true,
        ...(curatedOwner && { curatedOwner }),
      });
      // A vector from the previous model, still in the index.
      const embeddingId = await ctx.db.insert("skillEmbeddings", {
        skillId: id,
        embedding: fakeVector(9),
        isDelisted: false,
        embeddingMode: "full",
      });
      await ctx.db.insert("skillSummaries", {
        source: "example.com",
        skillId,
        name: skillId,
        installs: 499,
        skillDocId: id,
        isDelisted: false,
        lastSeenInApi: Date.now(),
        needsEmbedding: true,
        hasEmbedding: true,
        embeddingMode: "full",
        skillEmbeddingId: embeddingId,
      });
      return id;
    };
    return {
      tail: await seed("long-tail"),
      // Curated rows are exempt from the floor.
      curated: await seed("official", "vercel-labs"),
    };
  });

  vi.mocked(embedTexts).mockImplementation(async (inputs) =>
    inputs.map((_, i) => fakeVector(i)),
  );

  await t.action(internal.skills.embedSkillsBatch, {});
  await t.finishInProgressScheduledFunctions();

  expect(embedTexts).toHaveBeenCalledTimes(1);
  expect(vi.mocked(embedTexts).mock.calls[0][0]).toHaveLength(1);
  await t.run(async (ctx) => {
    const tailVector = await ctx.db
      .query("skillEmbeddings")
      .withIndex("by_skillId", (q) => q.eq("skillId", tail))
      .unique();
    expect(tailVector).toBeNull();
    expect((await ctx.db.get(tail))!.needsEmbedding).toBe(false);
    const tailSummary = await ctx.db
      .query("skillSummaries")
      .withIndex("by_skillDocId", (q) => q.eq("skillDocId", tail))
      .unique();
    expect(tailSummary!.needsEmbedding).toBe(false);
    expect(tailSummary!.hasEmbedding).toBe(false);
    expect(tailSummary!.skillEmbeddingId).toBeUndefined();

    const curatedSummary = await ctx.db
      .query("skillSummaries")
      .withIndex("by_skillDocId", (q) => q.eq("skillDocId", curated))
      .unique();
    expect(curatedSummary!.hasEmbedding).toBe(true);
    expect(curatedSummary!.needsEmbedding).toBe(false);
  });
});

test("a skill whose installs cross the floor is queued again", async () => {
  const t = makeTest();
  const sync = (installs: number) =>
    t.mutation(internal.skills.upsertSkillsBatch, {
      skills: [
        {
          source: "example.com",
          skillId: "climber",
          name: "climber",
          installs,
          isDuplicate: false,
        },
      ],
      leaderboard: "all-time",
    });
  const flags = () =>
    t.run(async (ctx) => {
      const skill = await ctx.db
        .query("skills")
        .withIndex("by_source_skillId", (q) =>
          q.eq("source", "example.com").eq("skillId", "climber"),
        )
        .unique();
      return {
        needsEmbedding: skill!.needsEmbedding,
        needsTagging: skill!.needsTagging,
      };
    });

  await sync(300);
  // The workers would clear these on a below-floor row.
  await t.run(async (ctx) => {
    const skill = await ctx.db
      .query("skills")
      .withIndex("by_source_skillId", (q) =>
        q.eq("source", "example.com").eq("skillId", "climber"),
      )
      .unique();
    await ctx.db.patch(skill!._id, {
      needsEmbedding: false,
      needsTagging: false,
    });
  });

  await sync(450);
  expect(await flags()).toEqual({ needsEmbedding: false, needsTagging: false });

  await sync(520);
  expect(await flags()).toEqual({ needsEmbedding: true, needsTagging: true });
});

test("embedSkillsBatch is a no-op when no skills are flagged", async () => {
  const t = makeTest();

  await t.run(async (ctx) => {
    // Insert a skill that's already embedded — should not be picked up.
    const id = await ctx.db.insert("skills", {
      source: "example.com",
      skillId: "already-embedded",
      name: "Already Embedded",
      installs: 1000,
      leaderboard: "all-time",
      lastSynced: Date.now(),
      needsEmbedding: false,
    });
    await ctx.db.insert("skillSummaries", {
      source: "example.com",
      skillId: "already-embedded",
      name: "Already Embedded",
      installs: 1000,
      skillDocId: id,
      isDelisted: false,
      lastSeenInApi: Date.now(),
      needsEmbedding: false,
      hasEmbedding: true,
    });
  });

  await t.action(internal.skills.embedSkillsBatch, {});
  await t.finishInProgressScheduledFunctions();

  expect(embedTexts).not.toHaveBeenCalled();
});

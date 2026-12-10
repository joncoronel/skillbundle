/**
 * `skills.listSitemapEntries`, the Convex side of src/lib/sitemap-files.ts. The URL
 * building is covered in sitemap-entries.test.ts; this covers which rows are
 * allowed in at all.
 */
import { test, expect } from "vitest";
import { api } from "../convex/_generated/api";
import { makeTest } from "./_setup";

test("GitHub-only and duplicate skills stay out of the sitemap", async () => {
  const t = makeTest();
  await t.run(async (ctx) => {
    const rows = [
      { skillId: "listed", isGitHubOnly: false, isDuplicate: false },
      { skillId: "github-only", isGitHubOnly: true, isDuplicate: false },
      { skillId: "duplicate", isGitHubOnly: false, isDuplicate: true },
    ];
    for (const { skillId, isGitHubOnly, isDuplicate } of rows) {
      const skillDocId = await ctx.db.insert("skills", {
        source: "owner/repo",
        skillId,
        name: skillId,
        installs: 0,
        leaderboard: isGitHubOnly ? "github" : "alltime",
        lastSynced: 0,
        isGitHubOnly,
      });
      await ctx.db.insert("skillSummaries", {
        source: "owner/repo",
        skillId,
        name: skillId,
        installs: 0,
        skillDocId,
        isDelisted: false,
        lastSeenInApi: 0,
        isGitHubOnly,
        isDuplicate,
      });
    }
  });

  const result = await t.query(api.skills.listSitemapEntries, {
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(result.page.map((e) => e.skillId)).toEqual(["listed"]);
});

test("a source range returns only its own live rows", async () => {
  const t = makeTest();
  await t.run(async (ctx) => {
    const rows = [
      { source: "alpha/repo", isDelisted: false },
      { source: "bravo/repo", isDelisted: false },
      { source: "bravo/old", isDelisted: true },
      { source: "echo/repo", isDelisted: false },
    ];
    for (const { source, isDelisted } of rows) {
      const skillDocId = await ctx.db.insert("skills", {
        source,
        skillId: "s",
        name: "s",
        installs: 0,
        leaderboard: "alltime",
        lastSynced: 0,
      });
      await ctx.db.insert("skillSummaries", {
        source,
        skillId: "s",
        name: "s",
        installs: 0,
        skillDocId,
        isDelisted,
        lastSeenInApi: 0,
      });
    }
  });

  const sources = async (fromSource?: string, toSource?: string) =>
    (
      await t.query(api.skills.listSitemapEntries, {
        paginationOpts: { numItems: 10, cursor: null },
        fromSource,
        toSource,
      })
    ).page.map((e) => e.source);

  // The bounds are [from, to): "b" is in, "e" is out.
  expect(await sources("b", "e")).toEqual(["bravo/repo"]);
  expect(await sources(undefined, "b")).toEqual(["alpha/repo"]);
  expect(await sources("e", undefined)).toEqual(["echo/repo"]);
});

test("minInstalls leaves out small skills but always keeps curated ones", async () => {
  const t = makeTest();
  await t.run(async (ctx) => {
    const rows = [
      { skillId: "big", installs: 500, curatedOwner: undefined },
      { skillId: "small", installs: 499, curatedOwner: undefined },
      { skillId: "small-official", installs: 3, curatedOwner: "vercel-labs" },
    ];
    for (const { skillId, installs, curatedOwner } of rows) {
      const skillDocId = await ctx.db.insert("skills", {
        source: "owner/repo",
        skillId,
        name: skillId,
        installs,
        leaderboard: "alltime",
        lastSynced: 0,
      });
      await ctx.db.insert("skillSummaries", {
        source: "owner/repo",
        skillId,
        name: skillId,
        installs,
        skillDocId,
        isDelisted: false,
        lastSeenInApi: 0,
        curatedOwner,
      });
    }
  });

  const ids = async (minInstalls?: number) =>
    (
      await t.query(api.skills.listSitemapEntries, {
        paginationOpts: { numItems: 10, cursor: null },
        fromSource: "o",
        minInstalls,
      })
    ).page
      .map((e) => e.skillId)
      .sort();

  expect(await ids(500)).toEqual(["big", "small-official"]);
  expect(await ids()).toEqual(["big", "small", "small-official"]);
});

/**
 * The Ignored Build Step's file rule (scripts/vercel-ignore-build.mjs). A skip
 * means no deploy, so the rule has to be narrow: anything that might reach the
 * site must build.
 */
import { test, expect } from "vitest";
import { cannotAffectSite } from "../scripts/vercel-ignore-build.mjs";

test("docs, tests and tooling that never ship are skipped", () => {
  for (const file of [
    "TODO.md",
    "docs/architecture.md",
    "tests/sitemap-query.test.ts",
    "tests/stubs/empty.ts",
    "e2e/instant-navigation.spec.ts",
    "plans/010-skill-page-cache.md",
    "reviews/sitemap-review.md",
    ".github/workflows/ci.yml",
    "vitest.config.ts",
    "playwright.config.ts",
  ]) {
    expect(cannotAffectSite(file), file).toBe(true);
  }
});

test("anything that can reach the site builds", () => {
  for (const file of [
    "app/page.tsx",
    "lib/sitemap-files.ts",
    // The site can depend on a new Convex function, so these build.
    "convex/skills.ts",
    "convex/_generated/api.d.ts",
    "next.config.ts",
    "package.json",
    "vercel.json",
    "scripts/vercel-ignore-build.mjs",
    // Prefix matches are on whole folder names only.
    "app/tests/page.tsx",
    "testsuite.ts",
  ]) {
    expect(cannotAffectSite(file), file).toBe(false);
  }
});

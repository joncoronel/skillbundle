/**
 * Skill page tags (src/lib/cache-tags.ts). The jobs Worker builds them to queue a
 * clear and the site builds them to tag the cache, so the function must be pure and
 * agree with the route's validator.
 */
import { test, expect } from "vitest";
import { isSkillPageTag, skillPageTag } from "../src/lib/cache-tags";

test("a skill page tag names its skill and is accepted by the route", () => {
  const tag = skillPageTag("owner/repo", "my-skill");
  expect(tag).toBe("skill:owner/repo/my-skill");
  expect(isSkillPageTag(tag)).toBe(true);
});

test("a tag past the 256-character cap is hashed, stably", () => {
  const long = "x".repeat(300);
  const tag = skillPageTag("owner/repo", long);
  expect(tag).toMatch(/^skill#[0-9a-f]{8}$/);
  expect(skillPageTag("owner/repo", long)).toBe(tag);
  expect(skillPageTag("owner/repo", long + "y")).not.toBe(tag);
  expect(isSkillPageTag(tag)).toBe(true);
});

test("the route's validator refuses anything else", () => {
  for (const tag of [
    "skill-sync",
    "home-popular",
    "skill:",
    "skill#123",
    "skill#zzzzzzzz",
    `skill:${"x".repeat(300)}`,
  ]) {
    expect(isSkillPageTag(tag), tag).toBe(false);
  }
});

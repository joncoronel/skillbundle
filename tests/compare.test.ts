import { expect, test } from "vitest";
import {
  compareHref,
  parseSkillsParam,
  serializeSkillsParam,
} from "../src/lib/compare";

test("skills survive the address, colons in their names too", () => {
  const refs = [
    { source: "acme/skills", skillId: "react:components" },
    { source: "example.com", skillId: "stitch::react" },
    { source: "acme/skills", skillId: "plain" },
  ];
  expect(parseSkillsParam(serializeSkillsParam(refs))).toEqual(refs);
  expect(compareHref(refs.slice(0, 1))).toBe(
    "/compare?skills=acme/skills:react:components",
  );
});

test("entries missing a half are dropped", () => {
  expect(parseSkillsParam("acme/skills:,:a,plain,")).toEqual([]);
});

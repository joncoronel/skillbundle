import { test, expect, describe } from "vitest";
import {
  kebabCase,
  matchesSkillId,
  matchesSkillIdExactly,
} from "../shared/skillMatch";

test("underscores fold like the official CLI does", () => {
  // A real skill: github/gh-aw's file is named `http_mcp_headers`, its slug
  // `http-mcp-headers`.
  expect(kebabCase("http_mcp_headers")).toBe("http-mcp-headers");
  // Mixed and repeated separators collapse to one dash, as the CLI does.
  expect(kebabCase("Deploy _ To__Vercel")).toBe("deploy-to-vercel");
});

describe("matchesSkillId", () => {
  test("exact name, exact kebab, and the documented loose prefix", () => {
    expect(
      matchesSkillId(
        "vercel-react-view-transitions",
        "vercel-react-view-transitions",
      ),
    ).toBe(true);
    expect(matchesSkillId("Next JS Development", "next-js-development")).toBe(
      true,
    );
    // Known looseness, parked in TODO.md — asserted so a change to it is
    // deliberate rather than incidental.
    expect(matchesSkillId("Next JS Development", "next")).toBe(true);
  });

  test("an unrelated name still misses", () => {
    expect(matchesSkillId("Deploy To Vercel", "react-best-practices")).toBe(
      false,
    );
  });
});

describe("matchesSkillIdExactly", () => {
  test("accepts an exact frontmatter name", () => {
    expect(matchesSkillIdExactly("panel-review", "panel-review")).toBe(true);
  });

  test("accepts a spaced name whose kebab form is the slug", () => {
    expect(
      matchesSkillIdExactly("Next JS Development", "next-js-development"),
    ).toBe(true);
  });

  test("REFUSES a shortened name", () => {
    // `matchesSkillId` takes it, which is what makes the two rules different.
    expect(matchesSkillIdExactly("panel-review", "panel")).toBe(false);
    expect(matchesSkillId("panel-review", "panel")).toBe(true);
  });

  test("REFUSES a prefix with no word boundary", () => {
    expect(matchesSkillIdExactly("Testing Library Helper", "test")).toBe(false);
  });

  test("REFUSES a name the slug merely extends", () => {
    // The reverse direction: nothing here is a prefix rule in either direction.
    expect(matchesSkillIdExactly("panel", "panel-review")).toBe(false);
  });

  test("REFUSES surrounding whitespace", () => {
    expect(matchesSkillIdExactly(" panel-review ", "panel-review")).toBe(false);
  });

  test("an unrelated name still misses", () => {
    expect(
      matchesSkillIdExactly("Deploy To Vercel", "react-best-practices"),
    ).toBe(false);
  });

  test("folds BOTH sides — the regression that shipped when only one was folded", () => {
    // A repo `owner/agent_skills` with a root SKILL.md named `agent_skills`.
    // Folding only the name compared "agent-skills" against the raw typed
    // "agent_skills" and refused a file whose name is exactly what was typed.
    expect(matchesSkillIdExactly("agent_skills", "agent_skills")).toBe(true);
    // The case the fold exists for still works.
    expect(matchesSkillIdExactly("http_mcp_headers", "http-mcp-headers")).toBe(
      true,
    );
    // And mixed case, which previously failed all three arms of both matchers.
    expect(matchesSkillIdExactly("Foo_Bar", "foo_bar")).toBe(true);
    // Still strict where it matters: a partial name is not a match.
    expect(matchesSkillIdExactly("panel-review", "panel")).toBe(false);
  });

  test("folds separators but NOT case", () => {
    // skills.sh's slugs are lowercase, so a difference in case is a signal, and a
    // separator is noise. Don't "simplify" the slug side to `kebabCase`: that
    // lowercases.
    expect(matchesSkillIdExactly("MySkill", "MySkill")).toBe(false);
    expect(matchesSkillIdExactly("My_Skill", "My_Skill")).toBe(false);
    // …while the separator fold this pair of commits exists for still works.
    expect(matchesSkillIdExactly("my_skill", "my-skill")).toBe(true);
  });

  test("stays a subset of the loose matcher", () => {
    // The module header frames these as loose vs strict, which only holds if
    // every exact match is also a loose one. Folding the slug side in one and
    // not the other broke that.
    for (const [name, slug] of [
      ["agent_skills", "agent_skills"],
      ["http_mcp_headers", "http-mcp-headers"],
      ["Foo_Bar", "foo_bar"],
      ["my_skill", "my-skill"],
    ] as const) {
      if (matchesSkillIdExactly(name, slug)) {
        expect(matchesSkillId(name, slug)).toBe(true);
      }
    }
  });
});

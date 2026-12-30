import { describe, expect, test } from "vitest";
import { auditInWords, verdictInWords } from "../src/lib/audit-words";
import { isHistoryCut, SKILL_VERSION_LIMIT } from "../src/lib/skill-copies";
import type { SkillAudits } from "../src/lib/catalog-types";

const audits = (...statuses: string[]) =>
  statuses.map((status) => ({ status })) as SkillAudits;

describe("what the auditors said", () => {
  test("all of them, never better than that they found nothing", () => {
    expect(verdictInWords(audits("fail", "warn", "pass"))).toBe(
      "1 of 3 auditors failed this skill, and 1 raised a warning.",
    );
    expect(verdictInWords(audits("warn", "pass"))).toBe(
      "1 of 2 auditors raised a warning.",
    );
    expect(verdictInWords(audits("pass"))).toContain("isn’t a promise");
    expect(verdictInWords(audits("unknown"))).toContain("haven’t reached");
  });

  test("each of them, the risk first and once", () => {
    const say = (summary: string, riskLevel?: string) =>
      auditInWords({ summary, riskLevel } as SkillAudits[number]);
    expect(say("Risk: CRITICAL · 2 issues", "CRITICAL").inShort).toBe(
      "Critical risk, 2 issues",
    );
    expect(say("", "SAFE").inShort).toBe("No risk found");
    expect(say("0 alerts", "NONE").inShort).toBe("0 alerts");
    const long = "It reads files. ".repeat(10).trim();
    expect(say(long, "LOW")).toEqual({
      said: long,
      isShort: false,
      inShort: "Low risk",
    });
  });
});

test("a history is cut when it's full and doesn't reach the first copy", () => {
  const versions = (n: number, isBaseline: boolean) =>
    Array.from({ length: n }, (_, i) => ({
      isBaseline: isBaseline && i === n - 1,
    }));
  expect(isHistoryCut(versions(SKILL_VERSION_LIMIT, false))).toBe(true);
  expect(isHistoryCut(versions(SKILL_VERSION_LIMIT, true))).toBe(false);
  expect(isHistoryCut(versions(3, false))).toBe(false);
});

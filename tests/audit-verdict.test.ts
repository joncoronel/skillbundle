/** One verdict from many audits (convex/lib/auditVerdict.ts). */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { worstVerdict } from "../convex/lib/auditVerdict";
import type { V1AuditEntry } from "../convex/lib/skillsApi";

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const audits = (...given: [status: string, riskLevel?: string][]) =>
  given.map(([status, riskLevel]) => ({
    provider: "p",
    slug: "p",
    summary: "",
    auditedAt: "",
    status,
    riskLevel,
  })) as V1AuditEntry[];

test("the worst status and the worst risk count, wherever they come from", () => {
  expect(worstVerdict([])).toEqual({ status: "unknown", risk: undefined });
  expect(worstVerdict(audits(["pass"]))).toEqual({
    status: "pass",
    risk: undefined,
  });
  expect(
    worstVerdict(audits(["fail", "LOW"], ["warn", "CRITICAL"], ["pass"])),
  ).toEqual({ status: "fail", risk: "CRITICAL" });
});

test("SAFE from one provider doesn't hide a higher risk from another", () => {
  // Until Dec 2026 it did, in this order, for about 91,000 skills.
  expect(worstVerdict(audits(["pass", "SAFE"], ["fail", "HIGH"]))).toEqual({
    status: "fail",
    risk: "HIGH",
  });
  expect(worstVerdict(audits(["pass", "SAFE"], ["pass", "NONE"])).risk).toBe(
    "SAFE",
  );
});

test("a status we don't know is not a pass, and doesn't hide a warning", () => {
  expect(worstVerdict(audits(["blocked"])).status).toBe("unknown");
  expect(worstVerdict(audits(["pass"], ["blocked"])).status).toBe("unknown");
  expect(worstVerdict(audits(["warn"], ["blocked"])).status).toBe("warn");
  expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("blocked"));
});

test("a risk level we don't know is left out", () => {
  const { risk } = worstVerdict(audits(["warn", "unknown"], ["pass", "LOW"]));
  expect(risk).toBe("LOW");
});

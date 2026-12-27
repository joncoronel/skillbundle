/** The one verdict and risk level a skill gets from all its audits. Shared by
 *  convex/audits.ts and jobs/src/audits.ts. */
import type { AuditStatus, V1AuditEntry } from "./skillsApi";

// From best to worst. skills.sh's answers aren't checked against these, and it has
// sent words its own docs don't list: "SAFE" is one provider's usual answer.
const STATUSES: readonly string[] = ["pass", "warn", "fail"];
const RISKS: readonly string[] = [
  "NONE",
  "SAFE",
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL",
];

/**
 * The worst of each. "unknown" when nobody has audited it, or when a provider said
 * something we don't know and none said worse than "pass": that must not read as a
 * pass. A risk level we don't know is left out.
 */
export function worstVerdict(audits: V1AuditEntry[]): {
  status: AuditStatus | "unknown";
  risk: string | undefined;
} {
  const statuses = audits.map((a) => STATUSES.indexOf(a.status));
  const strange = audits.filter((_, i) => statuses[i] === -1);
  if (strange.length > 0) {
    console.warn(
      `Unknown audit status from skills.sh: ${strange.map((a) => a.status).join(", ")}`,
    );
  }
  const worst = Math.max(-1, ...statuses);
  const isUnsure = worst === -1 || (worst === 0 && strange.length > 0);
  const risk = Math.max(
    -1,
    ...audits.map((a) => RISKS.indexOf(a.riskLevel ?? "")),
  );
  return {
    status: isUnsure ? "unknown" : (STATUSES[worst] as AuditStatus),
    risk: RISKS[risk],
  };
}

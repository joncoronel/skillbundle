import type { SkillAudits } from "@/lib/catalog-types";
import { plural } from "@/lib/utils";

/** What the auditors say, in words. */

/** Auditors say NONE or SAFE as well as LOW to CRITICAL. */
const NO_RISK = "No risk found";
const riskInWords = (level: string) =>
  level === "NONE" || level === "SAFE" ? NO_RISK : `${codeInWords(level)} risk`;

/** "EXTERNAL_DOWNLOADS" to "External downloads". */
export const codeInWords = (code: string) =>
  code.charAt(0) + code.slice(1).replace(/_/g, " ").toLowerCase();

/** All of them in a sentence. Never better than "found nothing": auditors have passed
 *  thousands of malicious skills. */
export function verdictInWords(audits: SkillAudits) {
  const count = (status: string) =>
    audits.filter((a) => a.status === status).length;
  const [failed, warned, passed] = [
    count("fail"),
    count("warn"),
    count("pass"),
  ];
  const of = `of ${plural(audits.length, "auditor")}`;
  if (failed && warned)
    return `${failed} ${of} failed this skill, and ${warned} raised a warning.`;
  if (failed) return `${failed} ${of} failed this skill.`;
  if (warned) return `${warned} ${of} raised a warning.`;
  if (passed)
    return `${passed} ${of} looked and found nothing. That isn’t a promise that it’s safe.`;
  return "Its auditors haven’t reached a verdict.";
}

/** What one auditor said: "Critical risk, 2 issues", and its summary when that is too long
 *  to be part of it. */
export function auditInWords({
  summary,
  riskLevel,
}: Pick<SkillAudits[number], "summary" | "riskLevel">) {
  const said = summary
    // The risk comes first anyway.
    .replace(/^\s*risk:\s*[a-z]+\b\s*[·•\-–:]?\s*/i, "")
    .trim();
  const isShort = said.length <= 70;
  const risk = riskLevel && riskInWords(riskLevel);
  // That there's no risk goes without saying, unless it's all there is.
  const inShort = [
    risk !== NO_RISK || !isShort || said === "" ? risk : null,
    ...(isShort ? said.split(" · ") : []),
  ]
    .filter((part) => !!part)
    .map((part, i) =>
      i === 0 ? part! : part!.charAt(0).toLowerCase() + part!.slice(1),
    )
    .join(", ");
  return { said, isShort, inShort };
}

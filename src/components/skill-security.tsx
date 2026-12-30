import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowUpRight01Icon } from "@hugeicons/core-free-icons";
import { AuditIcon } from "@/components/audit-status";
import { LongText } from "@/components/long-text";
import { auditInWords, codeInWords, verdictInWords } from "@/lib/audit-words";
import type { SkillAudits } from "@/lib/catalog-types";
import { externalAuditDetailUrl } from "@/lib/skill-urls";
import { formatDate } from "@/lib/utils";

/** What the auditors said, all of them and then each. */
export function SkillSecurity({
  source,
  skillId,
  audits,
  isGitHubOnly,
}: {
  source: string;
  skillId: string;
  audits: SkillAudits | null;
  isGitHubOnly: boolean;
}) {
  if (!audits?.length)
    return (
      <p className="max-w-[62ch] text-sm text-muted-foreground">
        {isGitHubOnly
          ? "Audits come from skills.sh, and this skill isn’t on it."
          : "Nobody has audited this skill yet."}{" "}
        Read its file before you install it.
      </p>
    );
  // What somebody found comes first.
  const ranked = audits.toSorted((a, b) => badness(b) - badness(a));
  return (
    <>
      <p className="max-w-[62ch]">{verdictInWords(audits)}</p>
      <ul className="mt-5 grid gap-5">
        {ranked.map((audit) => (
          <Audit
            key={audit.slug}
            audit={audit}
            href={externalAuditDetailUrl(source, skillId, audit.slug)}
          />
        ))}
      </ul>
    </>
  );
}

const badness = ({ status }: SkillAudits[number]) =>
  ["unknown", "pass", "warn", "fail"].indexOf(status);

/** What one auditor said. Nearly all of them say a few words, and one writes a paragraph,
 *  so there's nothing to open. */
function Audit({ audit, href }: { audit: SkillAudits[number]; href: string }) {
  const day = Date.parse(audit.auditedAt);
  // NO_CODE is there when it found nothing to list.
  const noticed = (audit.categories ?? []).filter((c) => c !== "NO_CODE");
  const { said, isShort, inShort } = auditInWords(audit);
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 text-sm sm:grid-cols-[auto_10.5rem_minmax(0,1fr)_auto]">
      <AuditIcon status={audit.status} className="mt-px" />
      <h3 className="font-semibold">{audit.provider}</h3>
      <div className="max-sm:order-last max-sm:col-span-2 max-sm:col-start-2">
        {/* What somebody found stands out from what nobody did. */}
        <p
          className={
            audit.status === "fail"
              ? "font-medium text-danger-foreground"
              : audit.status === "warn"
                ? "font-medium text-warning-foreground"
                : "text-muted-foreground"
          }
        >
          {inShort}
        </p>
        {!isShort && (
          <LongText className="mt-1 max-w-[62ch] leading-relaxed text-muted-foreground">
            {said}
          </LongText>
        )}
        {noticed.length > 0 && (
          <p className="mt-1 max-w-[62ch] leading-relaxed text-muted-foreground">
            Noticed: {noticed.map(codeInWords).join(", ").toLowerCase()}
          </p>
        )}
      </div>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${audit.provider}'s full report`}
        className="inline-flex items-center gap-1 text-muted-foreground underline-offset-3 hover:text-foreground hover:underline"
      >
        {Number.isNaN(day) ? "Report" : formatDate(day)}
        <HugeiconsIcon
          icon={ArrowUpRight01Icon}
          strokeWidth={2.2}
          className="size-3.5"
        />
      </a>
    </li>
  );
}

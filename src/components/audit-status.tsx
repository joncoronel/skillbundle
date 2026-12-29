import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  HelpCircleIcon,
  SecurityBlockIcon,
  SecurityCheckIcon,
} from "@hugeicons/core-free-icons";
import type { SkillAuditEntry } from "@/lib/catalog-types";
import { cn } from "@/lib/utils";

/**
 * How a security verdict looks, everywhere. A pass is neutral, never green: auditors
 * passed 3,841 of the malicious skills in Dec 2026 (shared/blockedSources.ts), so it
 * means nothing was found and no more than that.
 */
const LOOK = {
  pass: {
    icon: SecurityCheckIcon,
    text: "No issues found",
    tone: "text-foreground",
    fill: "bg-muted",
  },
  warn: {
    icon: Alert02Icon,
    text: "Warning",
    tone: "text-warning-foreground",
    fill: "bg-warning",
  },
  fail: {
    icon: SecurityBlockIcon,
    text: "Failed",
    tone: "text-danger-foreground",
    fill: "bg-danger",
  },
  unknown: {
    icon: HelpCircleIcon,
    // Both nobody having looked and a verdict we don't know.
    text: "No verdict",
    tone: "text-muted-foreground",
    fill: "bg-muted",
  },
} as const;

/** A word we don't know must not read as "No issues found". */
const lookOf = (status: string) =>
  LOOK[status as keyof typeof LOOK] ?? LOOK.unknown;

/** The worst verdict of all the auditors. */
export function worstAuditStatus(audits: SkillAuditEntry[]): string {
  if (audits.some((a) => a.status === "fail")) return "fail";
  if (audits.some((a) => a.status === "warn")) return "warn";
  return audits.every((a) => a.status === "pass") ? "pass" : "unknown";
}

export function AuditIcon({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const { icon, text, tone } = lookOf(status);
  return (
    <HugeiconsIcon
      icon={icon}
      strokeWidth={2.2}
      role="img"
      aria-label={`Security: ${text}`}
      className={cn(
        "size-4.5 shrink-0",
        tone,
        lookOf(status) === LOOK.unknown && "opacity-75",
        className,
      )}
    />
  );
}

export function AuditPill({
  status,
  children,
  isRaised = false,
  className,
}: {
  status: string;
  children?: ReactNode;
  /** On a grey ground, where a neutral pill would disappear. */
  isRaised?: boolean;
  className?: string;
}) {
  const { icon, text, tone, fill } = lookOf(status);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full py-1 pr-3 pl-2 text-xs font-semibold whitespace-nowrap",
        tone,
        isRaised && fill === "bg-muted" ? "bg-surface-3" : fill,
        className,
      )}
    >
      <HugeiconsIcon icon={icon} strokeWidth={2.2} className="size-4" />
      {children}
      {children ? <span className="sr-only">: {text}</span> : text}
    </span>
  );
}

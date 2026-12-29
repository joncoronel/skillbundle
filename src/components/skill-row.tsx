import { memo, type ReactNode } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  Add01Icon,
  ArrowDown02Icon,
  ArrowUp02Icon,
  CheckmarkBadge02Icon,
  GithubIcon,
  Tick02Icon,
  Unlink01Icon,
} from "@hugeicons/core-free-icons";
import Link from "@/components/link";
import { AuditIcon } from "@/components/audit-status";
import { QuickLook } from "@/components/quick-look";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/cubby-ui/tooltip";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { CATEGORY_LABELS, isCategoryKey } from "@shared/categories";
import type { LeaderboardRow } from "@/lib/catalog-types";
import {
  useIsSelectionAtCap,
  useIsSkillSelected,
  useSelectionActions,
} from "@/lib/selection";
import { breakable, renderHighlight } from "@/lib/search/highlight";
import { skillHref } from "@/lib/skill-urls";
import { cn, formatInstalls } from "@/lib/utils";

/** What a row shows. A search hit, a database row and a repo match all have it. */
export type SkillData = LeaderboardRow & {
  /** The name with what matched the search marked (src/lib/search/highlight.tsx). */
  nameHighlight?: string;
  /** Category keys, the main one first: what a search hit has instead of `category`. */
  tags?: string[];
};

/** Which installs a list is ranked by, when it isn't all of them. */
export type Board = "hot" | "trending";

export const skillKey = (s: { source: string; skillId: string }) =>
  `${s.source}/${s.skillId}`;

export function OfficialMark({
  owner,
  className,
}: {
  owner: string;
  className?: string;
}) {
  return (
    <Hint
      icon={CheckmarkBadge02Icon}
      label={`Official skill from ${owner}`}
      className={className}
    />
  );
}

/** A small sign with its meaning on hover. The label is also what a screen reader says,
 *  so it isn't a tab stop: sixty of those in a list would be in the way. */
function Hint({
  icon,
  label,
  className,
}: {
  icon: IconSvgElement;
  label: string;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            role="img"
            aria-label={label}
            className={cn("relative z-1 inline-flex shrink-0", className)}
          />
        }
      >
        <HugeiconsIcon icon={icon} strokeWidth={2.2} className="size-4" />
      </TooltipTrigger>
      <TooltipContent variant="inverse" className="max-w-56">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

function Installs({ skill, board }: { skill: SkillData; board?: Board }) {
  const recent =
    board === "trending"
      ? skill.trendingInstalls
      : board === "hot" && skill.hotChange !== undefined
        ? Math.max(0, skill.hotChange + (skill.hotInstallsYesterday ?? 0))
        : undefined;
  const change = board === "hot" ? skill.hotChange : undefined;
  return (
    <span className="flex min-w-13 flex-col items-end sm:min-w-16">
      <span className="font-semibold tabular-nums">
        {formatInstalls(recent ?? skill.installs)}
        <span className="sr-only"> installs</span>
      </span>
      {board && (
        <span className="flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          {change ? (
            <>
              <HugeiconsIcon
                icon={change > 0 ? ArrowUp02Icon : ArrowDown02Icon}
                strokeWidth={2.4}
                className="size-3"
              />
              {formatInstalls(Math.abs(change))}
              <span className="sr-only">
                {change > 0 ? "more" : "fewer"} than this hour yesterday
              </span>
            </>
          ) : recent === undefined ? null : board === "hot" ? (
            "this hour"
          ) : (
            "today"
          )}
        </span>
      )}
    </span>
  );
}

/** The round face of a button that adds something. */
export const PLUS_TICK =
  "grid size-10 shrink-0 place-items-center rounded-full bg-muted transition-[background-color,scale] duration-150 sm:size-9";

/** The plus that turns into a tick. */
export function PlusTick({ isOn }: { isOn: boolean }) {
  return (
    <span className="grid size-4.5 *:[grid-area:1/1]">
      <HugeiconsIcon
        icon={Add01Icon}
        strokeWidth={2.4}
        className={cn(
          "size-4.5 transition-[opacity,rotate] duration-200 motion-reduce:transition-none",
          isOn && "rotate-90 opacity-0",
        )}
      />
      <HugeiconsIcon
        icon={Tick02Icon}
        strokeWidth={2.8}
        className={cn(
          "size-4.5 transition-[opacity,rotate,scale] duration-200 motion-reduce:transition-none",
          !isOn && "scale-50 -rotate-45 opacity-0",
        )}
      />
    </span>
  );
}

/** Adds a skill to the pile at the bottom of the page. The plus turns into a tick. */
export function AddButton({
  skill,
  className,
  children,
}: {
  skill: { source: string; skillId: string; name: string };
  className?: string;
  children?: ReactNode;
}) {
  const { source, skillId, name } = skill;
  const isAdded = useIsSkillSelected(source, skillId);
  const isFull = useIsSelectionAtCap() && !isAdded;
  const { toggleSkill } = useSelectionActions();
  return (
    <button
      type="button"
      aria-pressed={isAdded}
      aria-label={`Add ${name} from ${source}`}
      disabled={isFull}
      onClick={() => toggleSkill({ source, skillId, name })}
      className={cn(
        PLUS_TICK,
        "cursor-pointer outline-none hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-92 disabled:opacity-40 aria-pressed:bg-yolk aria-pressed:text-yolk-foreground",
        className,
      )}
    >
      <PlusTick isOn={isAdded} />
      {children}
    </button>
  );
}

/**
 * A skill in a list. The name goes to its page. The rest of the row opens Quick look in
 * place, which only loads what it shows once it's open.
 */
export const SkillRow = memo(function SkillRow({
  skill,
  board,
  hideSource = false,
  isOpen,
  onToggle,
}: {
  skill: SkillData;
  board?: Board;
  /** On a page about one source, where every row would repeat it. */
  hideSource?: boolean;
  isOpen: boolean;
  /** Takes the row's key, so one function serves every row. */
  onToggle: (key: string) => void;
}) {
  const key = skillKey(skill);
  const category = skill.category ?? skill.tags?.[0];
  const panelId = `look-${key}`;
  return (
    <li
      className={cn(
        "group/row relative rounded-[1.25rem] transition-colors duration-150",
        isOpen ? "bg-muted" : "hover:bg-muted/70",
        // Rows off screen cost nothing until they're scrolled to. The length is a
        // guess for rows never drawn yet: one line of text, or two on a phone.
        !isOpen &&
          "[contain-intrinsic-size:auto_5.5rem] [content-visibility:auto] sm:[contain-intrinsic-size:auto_4.5rem]",
      )}
    >
      <div className="relative grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 px-4 py-3.5 sm:gap-x-6 sm:pr-3.5 sm:pl-5 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
        {/* Under everything else, so the whole row is the button without being
            wrapped in one: a link can't go inside a button. */}
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={panelId}
          aria-label={`Quick look at ${skill.name}`}
          onClick={() => onToggle(key)}
          className="absolute inset-0 cursor-pointer rounded-[1.25rem] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        />
        <div className="pointer-events-none min-w-0">
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 sm:flex-nowrap">
            <span className="flex max-w-full min-w-0 items-center gap-2">
              <Link
                href={skillHref(skill.source, skill.skillId)}
                data-title={skillHref(skill.source, skill.skillId)}
                className="pointer-events-auto relative z-1 line-clamp-2 rounded text-(length:--text-name) leading-snug font-semibold wrap-break-word underline-offset-3 hover:underline focus-visible:outline-2 focus-visible:outline-ring sm:block sm:truncate sm:leading-normal"
              >
                {skill.nameHighlight
                  ? renderHighlight(skill.nameHighlight)
                  : breakable(skill.name)}
              </Link>
              {skill.curatedOwner && (
                <OfficialMark
                  owner={skill.curatedOwner}
                  className="pointer-events-auto"
                />
              )}
            </span>
            {!hideSource && (
              <span className="min-w-0 truncate text-sm text-muted-foreground max-sm:w-full">
                {skill.source}
              </span>
            )}
          </p>
          {skill.description && (
            // Quick look says all of it, in this same place. So the line only stops
            // showing: taking it away would move the rest of the row.
            <p
              aria-hidden={isOpen || undefined}
              className={cn(
                "mt-0.5 truncate text-sm text-muted-foreground transition-opacity duration-150 max-sm:hidden",
                isOpen && "opacity-0",
              )}
            >
              {skill.description}
            </p>
          )}
        </div>
        {category && isCategoryKey(category) ? (
          <span className="pointer-events-none text-sm whitespace-nowrap text-muted-foreground max-lg:hidden">
            {CATEGORY_LABELS[category]}
          </span>
        ) : (
          <span className="max-lg:hidden" />
        )}
        {/* On every screen, a phone's too: what the audits say is never left out. */}
        <div className="pointer-events-none flex items-center justify-end gap-2 sm:gap-6">
          <span className="flex items-center gap-2 text-muted-foreground">
            {skill.isGitHubOnly && (
              <Hint
                icon={GithubIcon}
                label="Only on GitHub, not skills.sh, so it has no install count or security audits."
                className="pointer-events-auto"
              />
            )}
            {skill.hasContentFetchError && (
              <Hint
                icon={Unlink01Icon}
                label="We couldn't load its file, so installing it may fail."
                className="pointer-events-auto text-warning-foreground"
              />
            )}
            <AuditIcon status={skill.worstAuditStatus ?? "unknown"} />
          </span>
          <Installs skill={skill} board={board} />
        </div>
        <AddButton
          skill={skill}
          className={cn("relative z-1", isOpen && "bg-surface-3")}
        />
      </div>
      <QuickLook id={panelId} skill={skill} isOpen={isOpen} />
    </li>
  );
});

/** The white slab a list sits on. */
export const SLAB = "rounded-slab bg-card shadow-slab";

export function SkillRowsSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className={cn(SLAB, "p-2")} aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="flex items-center gap-6 py-3.5 pr-3.5 pl-4 sm:pl-5"
        >
          <div className="min-w-0 flex-1 space-y-2 py-1">
            <Skeleton className={cn("h-4", ["w-40", "w-32", "w-48"][i % 3])} />
            <Skeleton className="h-3.5 w-full max-w-md" />
          </div>
          <Skeleton className="h-4 w-12" />
          <Skeleton className="size-9 rounded-full" />
        </div>
      ))}
    </div>
  );
}

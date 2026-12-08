"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import NumberFlow from "@number-flow/react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  ArrowUpRight01Icon,
  StarIcon,
} from "@hugeicons/core-free-icons";
import { OfficialBadge } from "@/components/skill-badges";
import {
  AuditBadge,
  worstAuditStatus,
  type SkillAuditEntry,
} from "@/components/skill-audit-section";
import {
  InstallSparkline,
  InstallSparklineGhost,
} from "@/components/skill-install-sparkline";
import {
  MIN_POINTS,
  intFmt,
  weekGain,
  weekWindow,
  type SkillInsights,
  type SparklineHoverState,
} from "@/components/skill-chart-shared";
import { cn, formatInstalls } from "@/lib/utils";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import {
  RECORD_CARD_SNAPSHOTS,
  useLiveInsights,
} from "@/hooks/use-live-insights";
import { CATEGORY_LABELS, type CategoryKey } from "@/convex/lib/categories";
import { categoryHref } from "@/lib/skill-urls";

/**
 * The card's own chrome, exported because the page's loading skeleton draws the
 * same container and used to hand-copy this string 500 lines away in another
 * file. Retune the surface here and the skeleton follows.
 */
export const RECORD_SURFACE =
  "rounded-2xl bg-surface-3 shadow-[var(--surface-shadow-1),var(--surface-rim-1)]";

/**
 * Everything SkillBundle knows about a skill, as one panel in the sidebar.
 *
 * This started as a full-width strip under the title and was wrong there for a
 * reason worth recording, because it is not obvious until you see it with real
 * content: a skill description is a paragraph capped at a readable measure, so
 * beside it roughly 45% of a 1152px page is empty — and a long description
 * (`agent-browser` runs to 13 lines) turns that into a 500px column of nothing.
 * Filling it with a four-cell stat strip made it worse, not better: at ~280px
 * per cell, a skill with no rank and no weekly gain showed two big dashes and
 * two explanatory notes, which reads as broken rather than as unknown.
 *
 * Narrow fixes both. The facts stack into label/value rows where a missing
 * value is a short phrase ("Not ranked") instead of a dash marooned in a wide
 * cell, and the panel occupies the space the lead was never going to use.
 *
 * It is the ONE card on the page, and that is the rule rather than a
 * coincidence: this panel is the only genuinely object-like thing here — a
 * fixed instrument readout — while everything else, including the SKILL.md, is
 * text flowing down a column. A card was tried on the document and abandoned
 * for a reason that does not apply here: a card announces its edges, and a
 * 20,000px document has no edge on screen for almost the whole time you are
 * inside it. A ~400px sidebar panel is exactly the size where the device works,
 * because all four edges are visible at once.
 *
 * `surface-3` at `shadowLevel` 1, matching the Card default — a tonal lift and
 * a hairline ring, no drop shadow. Depth declared once (DESIGN.md §6), so do
 * not add a border back on top of it.
 *
 * Every block inside it names one subject and holds only facts about that
 * subject: the install total owns its trailing-week delta and its trend line,
 * the repository owns its star count. An earlier version had a fourth block
 * with no subject at all — a bare list of three measurements between Installs
 * and Repository — and it showed: the delta sat away from the number it was a
 * delta OF, and the star count needed the caption "on the source repo" to say
 * what it counted. A caption explaining what a row is doing there is the
 * grouping asking to be fixed.
 *
 * `action` is the exception to that rule, and it earns it. The Add-to-bundle
 * button used to sit above the card as a separate element of exactly the same
 * width, which is the one arrangement that reads as a mistake: two objects that
 * agree on every dimension but do not touch look like one object that came
 * apart, not like two things. Inside, it is the card's first block, divided by
 * the same hairline as every other, and the sidebar becomes a single object —
 * this is the skill, take it, here is what we know about it. The card was
 * already not a pure readout; View trend, Verdicts and History are all controls
 * within it.
 *
 * ── Why everything below the action collapses ─────────────────────────────
 *
 * The page has two phases and they never overlap. Deciding — masthead through
 * History — is when these facts are worth their space and navigation is worth
 * nothing, because the reader has not entered the document. Reading is the
 * reverse: the outline earns the column and an install count does not, since
 * the decision it informs has already been made. Only the action spans both.
 *
 * So the card is the full record until the reader reaches the SKILL.md, then
 * folds to just its action and hands the column to the rail. That is what lets
 * ONE 272px column do the job two columns were doing: 435px of card plus 695px
 * of rail does not fit in a 900px viewport, and 56px plus 695px does. The old
 * layout bought that space by widening the whole page to 92rem, which only
 * worked past ~1400px and cost the document 120px at the very breakpoint where
 * the rail appeared.
 *
 * The trigger is a boundary, not a distance — `#documentation` crossing the
 * same line the rail's scroll spy reads — so the fold lands at a moment the
 * reader can feel rather than after some number of pixels.
 *
 * Install rank is deliberately absent. It is still loaded (the install chart
 * reads the same `insights` object) but it answers a leaderboard question
 * rather than a "should I depend on this" one, and beside a raw install count
 * it was the weaker of two numbers saying roughly the same thing.
 */
export function SkillRecord({
  detailBase,
  externalUrl,
  externalIcon,
  externalLabel,
  curatedOwner,
  copiesCount,
  isRenamed,
  source,
  skillId,
  updatedKind,
  updatedDate,
  audits,
  stars,
  categories,
  action,
  collapsed = false,
  className,
}: {
  /**
   * The skill's own base path (`skillHref(source, skillId)`). The card's three
   * drill-in controls — View trend, Verdicts, History — are links to the tab
   * routes under it. They used to open dialogs; the tabs replaced those, and a
   * link the router can prefetch beats a modal re-rendering the same data.
   */
  detailBase: string;
  externalUrl: string;
  externalIcon: IconSvgElement;
  externalLabel: string;
  curatedOwner?: string;
  /** How many other repos publish this content. 0 hides the Copies row. */
  copiesCount: number;
  /** This source is an older name for a repo that now lives elsewhere. */
  isRenamed: boolean;
  /** Which skill's install numbers to load (hooks/use-live-insights.ts). */
  source: string;
  skillId: string;
  updatedKind: string;
  updatedDate: string;
  audits: SkillAuditEntry[] | null;
  /** `null` hides the line (no repo, or GitHub didn't answer). `undefined`
   *  means still loading and draws the line's skeleton, for callers that
   *  fetch stars after the page (the TanStack Start route does, so a failed
   *  GitHub call isn't cached with the page). */
  stars: number | null | undefined;
  /** Main category first. Empty hides the block rather than saying
   *  "Uncategorized". */
  categories: CategoryKey[];
  /** The primary action, rendered as the card's first block. */
  action?: React.ReactNode;
  /**
   * Fold everything below the action away. The caller owns this because the
   * card cannot know whether it is the sticky sidebar of a long document or a
   * block in a stacked column — see the header comment for when it is true.
   */
  collapsed?: boolean;
  className?: string;
}) {
  const categoriesLabelId = useId();
  // Loaded in the browser, not part of the cached page: the number changes
  // daily, and keeping it in the page rebuilt every page every day.
  const { data: insights, failed: insightsFailed } = useLiveInsights(
    source,
    skillId,
    RECORD_CARD_SNAPSHOTS,
  );

  return (
    <div className={cn(RECORD_SURFACE, className)}>
      {/* `px-4`, the same inset as every block below, so the button's edges sit
          on the same two lines as the labels and values it caps. `p-3` was the
          alternative and it looked like a lid rather than the top of the
          object. */}
      {action && <div className="px-4 py-3">{action}</div>}

      {/* Same collapse as the header menu and the section rail — 0fr → 1fr, one
          curve, `visibility` for the closed state. header-pill.tsx has the
          measurements for why it's `visibility` and not `display: none`/`inert`.

          `visibility` matters more here than there: a clipped block stays in the
          tab order, and tabbing into a zero-height container scrolls it into
          view. This card collapses on SCROLL, so that would drag it open
          unprompted while somebody reads.

          `divide-y` moved off the card root and onto this group, with the
          matching `border-t` — on the root, the divider between the action and
          a zero-height group rendered as a stray hairline pinned to the card's
          bottom edge. */}
      <div
        className={cn(
          "grid transition-[grid-template-rows,visibility] duration-400 ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none",
          collapsed ? "invisible grid-rows-[0fr]" : "visible grid-rows-[1fr]",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div
            className={cn(
              "divide-y divide-border",
              action && "border-t border-border",
            )}
          >
            <div className="px-4 py-4">
              {/* Skeleton until the numbers load. Never a stale count: the
                  cached page has no number here at all. */}
              {insights ? (
                <RecordInstalls insights={insights} detailBase={detailBase} />
              ) : insightsFailed ? (
                <>
                  <p className="text-xs font-medium text-muted-foreground">
                    Installs
                  </p>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    Install numbers didn&apos;t load. Reload the page to try
                    again.
                  </p>
                </>
              ) : (
                <RecordInstallsSkeleton />
              )}
            </div>

            <div className="px-4 py-3">
              <p className="text-xs font-medium text-muted-foreground">
                Repository
              </p>
              <a
                href={externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group mt-1.5 flex max-w-full min-w-0 items-center gap-1.5 text-sm text-foreground transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring/50"
              >
                <HugeiconsIcon
                  icon={externalIcon}
                  strokeWidth={2}
                  className="size-3.5 shrink-0 text-muted-foreground"
                />
                <span className="truncate group-hover:underline">
                  {externalLabel}
                </span>
                {curatedOwner && <OfficialBadge owner={curatedOwner} />}
                {/* A fact about the repository, so it rides the repository
                    row. It replaced a full-width info callout at the top of
                    the page, which read as a warning: a rename breaks
                    nothing, because GitHub 301s the old name and the CLI
                    clones through the redirect. */}
                {isRenamed && (
                  <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-(length:--text-micro) font-medium text-muted-foreground">
                    Renamed
                  </span>
                )}
                <HugeiconsIcon
                  icon={ArrowUpRight01Icon}
                  strokeWidth={2}
                  className="size-3 shrink-0 text-muted-foreground/70"
                />
              </a>

              {/* Stars as a meta line under the repo, the way a repo is captioned
            everywhere a developer already reads one — glyph, then count, no
            label. A labelled `GitHub stars … 40.5k` row said "GitHub" twice
            (the repo link above it carries the mark) and set a secondary fact
            in the same weight as the primary ones. The star does the naming,
            which is what an icon this well known is for; the accessible name
            still spells it out, because a glyph is not a word. */}
              {/* Same geometry as SkillDetailPageSkeleton's star line, so
                  nothing moves when the count arrives. */}
              {stars === undefined && (
                <div className="mt-2 flex items-center gap-1.5">
                  <Skeleton className="size-3.5 shrink-0 rounded-full" />
                  <Skeleton className="h-3 w-10" />
                </div>
              )}
              {stars != null && (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <HugeiconsIcon
                    icon={StarIcon}
                    strokeWidth={2}
                    className="size-3.5 shrink-0"
                  />
                  {/* `text-box` trim: the digits' line box carries half-leading and
                descender space the star icon does not, which dropped the number
                ~0.5px below the glyph's optical centre. Trimming to the cap and
                alphabetic edges lines the two up on what the eye actually
                sees. */}
                  <span className="font-medium text-foreground tabular-nums [text-box:trim-both_cap_alphabetic]">
                    {formatInstalls(stars)}
                  </span>
                  <span className="sr-only">GitHub stars</span>
                </p>
              )}
            </div>

            {/* Chips link to the filtered catalog, which is also how people
                find the Category filter. Filled so they read as controls. */}
            {categories.length > 0 && (
              <div className="px-4 py-3">
                <p
                  id={categoriesLabelId}
                  className="text-xs font-medium text-muted-foreground"
                >
                  {categories.length === 1 ? "Category" : "Categories"}
                </p>
                <ul
                  aria-labelledby={categoriesLabelId}
                  className="mt-2 flex flex-wrap gap-1.5"
                >
                  {categories.map((key) => (
                    <li key={key}>
                      <Link
                        href={categoryHref(key)}
                        className="inline-flex rounded-md bg-muted px-2 py-1 text-xs font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring/50"
                      >
                        {CATEGORY_LABELS[key]}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {audits && audits.length > 0 && (
              <div className="px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-medium text-muted-foreground">
                    Security
                  </p>
                  <AuditBadge status={worstAuditStatus(audits)} />
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-3">
                  <span className="text-sm text-foreground">
                    {audits.length === 1
                      ? audits[0].provider
                      : `${audits.length} providers`}
                  </span>
                  <Link
                    href={`${detailBase}/security`}
                    className="inline-flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring/50"
                  >
                    Verdicts
                    <HugeiconsIcon
                      icon={ArrowRight01Icon}
                      strokeWidth={2}
                      className="size-3"
                    />
                  </Link>
                </div>
              </div>
            )}

            {/* Copies, when there are any. The card's other rows already
                work this way: a fact plus the tab that expands it. This was
                the one thing SkillBundle knows about a skill that the card
                did not carry, and its section used to sit inline on the
                Overview at 649px tall. */}
            {copiesCount > 0 && (
              <div className="px-4 py-3">
                <p className="text-xs font-medium text-muted-foreground">
                  Also published at
                </p>
                <div className="mt-1.5 flex items-center justify-between gap-3">
                  <span className="text-sm text-foreground">
                    {copiesCount} other {copiesCount === 1 ? "place" : "places"}
                  </span>
                  <Link
                    href={`${detailBase}/copies`}
                    className="inline-flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring/50"
                  >
                    Copies
                    <HugeiconsIcon
                      icon={ArrowRight01Icon}
                      strokeWidth={2}
                      className="size-3"
                    />
                  </Link>
                </div>
              </div>
            )}

            <div className="px-4 py-3">
              <p className="text-xs font-medium text-muted-foreground">
                {updatedKind}
              </p>
              <div className="mt-1.5 flex items-center justify-between gap-3">
                <span className="text-sm text-foreground">{updatedDate}</span>
                <Link
                  href={`${detailBase}/history`}
                  className="inline-flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring/50"
                >
                  History
                  <HugeiconsIcon
                    icon={ArrowRight01Icon}
                    strokeWidth={2}
                    className="size-3"
                  />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function FactRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function Value({
  children,
  muted,
  className,
}: {
  children: React.ReactNode;
  muted?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "text-sm font-medium tabular-nums",
        muted ? "text-muted-foreground" : "text-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** "2026-05-30" → "May 30, 2026" (UTC noon so the label never slips a day). */
function formatDay(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * The installs block: total, week gain, sparkline. Rendered only once the
 * real numbers have loaded; RecordInstallsSkeleton stands in until then. No
 * stale number is ever on screen, so nothing rolls on arrival. NumberFlow only
 * animates when the value changes after mount, which here means a sparkline
 * scrub.
 */
function RecordInstalls({
  insights,
  detailBase,
}: {
  insights: SkillInsights;
  detailBase: string;
}) {
  const { snapshots, installs } = insights;
  const hasChart = snapshots.length >= MIN_POINTS;
  const gain = weekGain(snapshots);
  // Same trailing-week window the "Past 7 days" row counts from, so the line's
  // leftmost point is exactly that row's baseline and the two cannot drift.
  // Memoized because the sparkline reports the hovered day back to `setHover`
  // below, and that re-renders this component. `weekWindow` returns a fresh
  // slice each call, so without this the chart re-renders on every hover, which
  // re-pushes its props to the chart host and cancels the focus dot's animation
  // mid-flight — the dot then jumps instead of travelling.
  const sparkPoints = useMemo(() => weekWindow(snapshots), [snapshots]);

  // Hovering the sparkline scrubs the install total. The scrub stays inside the
  // installs block — the value rolls and the label becomes the date — so no
  // neighbouring row is left quietly describing a different day.
  const [hover, setHover] = useState<SparklineHoverState>(null);

  return (
    <>
      <p
        className={cn(
          "text-xs font-medium text-muted-foreground",
          hover && "tabular-nums",
        )}
      >
        {hover ? formatDay(hover.day) : "Installs"}
      </p>

      {/* min-h reserves NumberFlow's animated height — the digit-roll mask
          adds ~8px the first time it runs — so the sparkline never shifts. */}
      <div className="mt-1.5 flex min-h-9 items-center">
        {hover || installs != null ? (
          <NumberFlow
            value={hover ? hover.value : (installs as number)}
            format={{ notation: "compact", maximumFractionDigits: 1 }}
            className="text-2xl leading-none font-semibold text-foreground"
            aria-label={`${hover ? hover.value : installs} installs`}
          />
        ) : (
          // `installs` is null only for an orphaned row. A dash, never a zero:
          // a wrong number reads as fact, in the accessible name as much as
          // on screen.
          <span
            // `role="img"` so the aria-label is allowed to stand in for
            // the dash. On a bare span the role is `generic`, which
            // prohibits aria-label, and AT read out the raw character.
            role="img"
            className="text-2xl leading-none font-semibold text-muted-foreground"
            aria-label="Install count unavailable"
          >
            —
          </span>
        )}
      </div>

      {/* The delta belongs to the number above it, not to a list of loose
          measurements. It sits between the total and the chart so the two
          figures read together and the sparkline below illustrates them
          both. It stays put during a sparkline scrub, correctly: it is a
          fixed trailing-window stat, not a value for the hovered day. */}
      <dl className="mt-2">
        <FactRow label="Past 7 days">
          {gain != null ? (
            <Value className="text-success-foreground">+{intFmt(gain)}</Value>
          ) : (
            <Value muted>No change</Value>
          )}
        </FactRow>
      </dl>

      {hasChart ? (
        <>
          <div className="mt-3">
            <InstallSparkline points={sparkPoints} onHover={setHover} />
          </div>
          <Link
            href={`${detailBase}/stats`}
            className="mt-1.5 inline-flex items-center gap-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring/50"
          >
            View trend
            <HugeiconsIcon
              icon={ArrowRight01Icon}
              strokeWidth={2}
              className="size-3"
            />
          </Link>
        </>
      ) : (
        // Pre-chart state: a ghost line fading into the history not yet
        // recorded, so it reads as a placeholder rather than a flat trend.
        <div className="mt-3">
          <InstallSparklineGhost />
          <p className="mt-2 text-xs text-muted-foreground">
            Recording daily. The trend appears once there&apos;s enough history.
          </p>
        </div>
      )}
    </>
  );
}

/**
 * The installs block's shape, while the numbers load and in the page's
 * loading skeleton. The real label is kept so the card doesn't relabel itself, and
 * each placeholder matches its block's height (min-h-9 number row, the fact
 * row, the 7:1 sparkline and its link), so nothing moves when the numbers
 * load for a skill with a trend line, which is most of them. A skill too new
 * for one shows the ghost and a two-line note instead, ~24px taller, so its
 * card grows once; padding every chart to fit that rarer case was the worse
 * trade. Not the ghost sparkline here: that one means "no history yet".
 */
export function RecordInstallsSkeleton() {
  // The label stays readable and the block reports itself busy, so a screen
  // reader hears "Installs" and that it is loading; only the placeholders
  // are hidden.
  return (
    <div aria-busy="true">
      <p className="text-xs font-medium text-muted-foreground">Installs</p>
      <div aria-hidden>
        <div className="mt-1.5 flex min-h-9 items-center">
          <Skeleton className="h-6 w-16" />
        </div>
        <dl className="mt-2">
          <FactRow label="Past 7 days">
            <Skeleton className="h-4 w-10" />
          </FactRow>
        </dl>
        <div className="mt-3">
          <Skeleton className="aspect-7 w-full" />
          <Skeleton className="mt-1.5 h-4 w-20" />
        </div>
      </div>
    </div>
  );
}

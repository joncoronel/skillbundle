import Link from "@/components/link";
import { useLocation } from "@tanstack/react-router";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/cubby-ui/tabs";
import { cn } from "@/lib/utils";
import { skillTabHref } from "@/lib/skill-urls";

/**
 * The skill page's tab strip: Overview, History, Stats, Security, and Copies
 * on skills that have any. Each tab is a ROUTE (`/{source}/{skillId}`,
 * `.../history`, `.../stats`, `.../security`, `.../copies`),
 * not client tab state — every tab keeps its own URL, cached page, and
 * metadata, and the layout above this strip persists across the navigation so
 * switching tabs never re-renders the masthead.
 *
 * Built on the cubby-ui Tabs (Base UI) for its sliding underline indicator,
 * with two deliberate departures from the usual composition:
 *
 *   - Each trigger renders as a `<Link>` (`nativeButton={false}`), so a click
 *     is a real navigation the router preloads. `value` is controlled by the
 *     current path's last segment (`history`, `stats`, … or the skill itself
 *     on Overview), so the indicator slides when the ROUTE changes, not when
 *     Base UI thinks a tab was picked. `activateOnFocus` is off for the same
 *     reason: arrow keys move focus between the links, Enter follows one, and
 *     Base UI never activates a tab the router hasn't.
 *   - Each tab REPLACES the history entry rather than adding one, so Back
 *     leaves the skill instead of walking back through every tab visited.
 *     It also keeps the switch quick on phones: Chrome on Android holds the
 *     first frame after a `pushState` for 300-400ms, freezing the new tab
 *     with it: a revisited tab took 540-777ms to show on a Galaxy S25 Ultra,
 *     and 160-176ms with `replace`. Each tab still has its own URL to share
 *     or reload.
 *   - There are no `TabsPanels`, and no entrance on the content. The panel is
 *     whatever page the router renders below, arriving through its own
 *     `pendingComponent`; a fade on top of that was tried and cut.
 */
const SKILL_TABS = [
  { slug: "overview", label: "Overview" },
  { slug: "history", label: "History" },
  { slug: "stats", label: "Stats" },
  { slug: "security", label: "Security" },
] as const;

/**
 * Appended for skills that have aliases or forks, never filtered back out.
 * It lived inside `SKILL_TABS` and was removed again in two places, so the
 * constant did not mean "the tabs" and a reader had to check both filters to
 * know what renders.
 *
 * History, Stats and Security are dimensions every skill has, possibly empty.
 * Copies is a condition most skills do not meet, so a permanent tab reading
 * "published in one place" across the catalog would be chrome, and the tab
 * appearing is itself information.
 */
const COPIES_TAB = { slug: "copies", label: "Copies" } as const;

const ALL_TABS = [...SKILL_TABS, COPIES_TAB];

type SkillTabSlug = (typeof ALL_TABS)[number]["slug"];

/** The active tab for the path's last segment: a tab slug, else Overview (on
 *  Overview the last segment is the skill id). */
function activeSkillTab(lastSegment: string): SkillTabSlug {
  return ALL_TABS.find((t) => t.slug === lastSegment)?.slug ?? "overview";
}

export function SkillTabs({
  base,
  hasCopies,
  className,
}: {
  /** The skill's own path (`skillHref(source, skillId)`). */
  base: string;
  /** Whether this skill has aliases or forks, which adds the Copies tab. */
  hasCopies: boolean;
  className?: string;
}) {
  const active = activeSkillTab(
    useLocation({
      select: (l) => l.pathname.split("/").filter(Boolean).at(-1) ?? "",
    }),
  );
  const tabs = hasCopies ? ALL_TABS : SKILL_TABS;

  return (
    <SkillTabsFrame className={className}>
      <Tabs value={active}>
        <TabsList
          variant="underline"
          activateOnFocus={false}
          // The frame draws the divider as a full-width hairline; the list's
          // own two-pixel divider would double it. `-mb-px` sits the sliding
          // indicator on the frame's line.
          //
          // On touch screens the indicator jumps and the labels recolour at
          // once. Chrome on Android still holds frames for ~340ms around the
          // URL change when something is animating, even with `replace`, so
          // the slide froze partway (filmed on a Galaxy S25 Ultra). The new
          // tab itself shows in ~170ms.
          className={cn(
            "-mb-px [&_[data-slot=tabs-divider]]:hidden",
            "pointer-coarse:[&_[data-slot=tab-indicator]]:transition-none pointer-coarse:[&_[data-slot=tabs-trigger]]:transition-none",
            // Reduced motion: the same jump everywhere. Upstream's indicator
            // has no reduced-motion rule.
            "motion-reduce:[&_[data-slot=tab-indicator]]:transition-none",
          )}
          aria-label="Skill sections"
        >
          {tabs.map((tab) => (
            <TabsTrigger
              key={tab.slug}
              value={tab.slug}
              nativeButton={false}
              render={<Link href={skillTabHref(base, tab.slug)} replace />}
            >
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </SkillTabsFrame>
  );
}

/**
 * The strip's chrome — the full-width hairline the tabs sit on — shared with
 * the skeleton so the two cannot drift.
 */
function SkillTabsFrame({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("border-b border-border", className)}>{children}</div>
  );
}

/**
 * The strip as the masthead skeleton draws it: the same four labels in the
 * same boxes as plain text rather than links, none active. Real text, because
 * none of it depends on the skill — only the hrefs do, and those arrive with
 * the masthead. Box metrics mirror the medium underline trigger.
 */
export function SkillTabsSkeleton({ className }: { className?: string }) {
  return (
    <SkillTabsFrame className={className}>
      {/* The four tabs every skill has. Copies depends on the skill, so the
          skeleton cannot know about it and does not reserve a box for it. */}
      <div className="flex gap-x-1 pb-1">
        {SKILL_TABS.map((tab) => (
          <span
            key={tab.slug}
            className="px-2.5 py-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground"
          >
            {tab.label}
          </span>
        ))}
      </div>
    </SkillTabsFrame>
  );
}

"use client";

import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { SkillSection } from "@/components/skill-section";
import {
  COPIES_SECTION,
  SkillCopies,
  type CopyEntry,
  type CopyKind,
} from "@/components/skill-copies";
import { LIVE_GC_TIME, useLiveInsights } from "@/hooks/use-live-insights";

/**
 * The Copies tab's ranked list, loaded in the browser.
 *
 * Install counts here decide the row ORDER, the bar widths and the total, so
 * they can't come from the cached page: that copy is kept for weeks
 * (lib/skill-cache.ts), and a week-old ranking can name the wrong copy as the
 * one to depend on. Showing cached rows and then updating them live would
 * reorder the list under the reader. So the whole list waits behind skeleton
 * rows (as many as the cached page says there are copies) and appears once,
 * already ranked.
 *
 * Two queries, started together: the copies with their counts, and this
 * skill's own count (`limit: 1`, no history needed). Both stay cached for 30
 * minutes after leaving the tab (`gcTime`, see hooks/use-live-insights.ts), so
 * switching tabs and back shows the list at once.
 */
export function SkillCopiesLive({
  source,
  skillId,
  rows,
}: {
  source: string;
  skillId: string;
  /** Rows to sketch while loading: this skill plus its cached copies. */
  rows: number;
}) {
  const copiesQuery = useQuery({
    ...convexQuery(api.duplicates.getSkillCopies, { source, skillId }),
    gcTime: LIVE_GC_TIME,
  });
  const copies = copiesQuery.data;
  const { data: self, failed: selfFailed } = useLiveInsights(
    source,
    skillId,
    1,
  );

  if (copiesQuery.isError || selfFailed) {
    return (
      <SkillSection {...COPIES_SECTION} className="mt-8">
        <p className="text-sm text-muted-foreground">
          The list of copies didn&apos;t load. Reload the page to try again.
        </p>
      </SkillSection>
    );
  }
  if (!copies || !self) return <SkillCopiesSkeleton rows={rows} />;

  const entries: CopyEntry[] = [
    // `installs` is null only for an orphaned row (see getInsights); 0 ranks
    // it last rather than inventing a count.
    { source, skillId, installs: self.installs ?? 0, kind: "self" },
    ...copies.aliases.map((a) => ({
      source: a.source,
      skillId: a.skillId,
      installs: a.installs,
      // `isLive` marks the repo's current name; every other alias is a name it
      // used to have. Both install fine, because GitHub 301s an old repo name
      // and the CLI clones through the redirect.
      kind: aliasKind(a.isLive),
    })),
    ...copies.forks.map((f) => ({
      source: f.source,
      skillId: f.skillId,
      installs: f.installs,
      kind: "other-repo" as const,
    })),
  ];

  return <SkillCopies entries={entries} className="mt-8" />;
}

/** Widens the literal to `CopyKind` so the entry list needs no cast. */
function aliasKind(isLive: boolean): CopyKind {
  return isLive ? "current-name" : "former-name";
}

/**
 * The Copies pane as placeholders: summary line and `rows` rows in the real
 * row's grid. Used while the live list loads (with the true row count) and as
 * the tab's `loading.tsx` body (3, before the count is known).
 */
export function SkillCopiesSkeleton({ rows = 3 }: { rows?: number }) {
  // Busy on the wrapper, not the hidden rows (aria-busy on an aria-hidden
  // node is ignored), so the section title is read along with its state.
  return (
    <div aria-busy="true">
      <SkillSection
        {...COPIES_SECTION}
        summary={<Skeleton className="h-4 w-52" />}
        className="mt-8"
      >
        <div aria-hidden>
          {/* The same grid the real row uses, so the placeholder is one line
            above `sm` rather than two. Stacked, each row stood ~14px taller
            than what it stands in for and the page shifted when the pane
            landed. */}
          {Array.from({ length: rows }, (_, row) => (
            <div
              key={row}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-2.5 py-3.5 sm:grid-cols-[minmax(0,17rem)_8.5rem_minmax(0,1fr)_auto]"
            >
              <Skeleton className="h-5 w-48" />
              <Skeleton className="hidden h-3 w-20 sm:block" />
              <Skeleton className="order-last col-span-2 h-1.5 w-full rounded-full sm:order-none sm:col-span-1" />
              <Skeleton className="h-3 w-20 justify-self-end" />
            </div>
          ))}
        </div>
      </SkillSection>
    </div>
  );
}

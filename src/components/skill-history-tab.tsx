import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { SkillSection } from "@/components/skill-section";
import { SkillHistory } from "@/components/skill-history";
import { SkillTabEmpty } from "@/components/skill-tab-empty";
import type { loadSkillRelations } from "@/lib/skill-cache";

/**
 * The History tab's body, given its data (src/lib/skill-routes.tsx loads it).
 * The timeline itself is unchanged from when it was a section of the overview
 * (src/components/skill-history.tsx, including its `id="history"` anchor, which
 * the e2e history spec selects by); what changed is the address — a SKILL.md
 * runs to tens of KB, so as an inline section the timeline and the document
 * were always fighting for the same column. As a tab it gets the full reading
 * measure and its own URL to link to.
 */
export function SkillHistoryTabView({
  versions,
}: {
  versions: Awaited<ReturnType<typeof loadSkillRelations>>["versions"];
}) {
  return (
    <SkillHistory
      versions={versions}
      className="mt-8"
      empty={
        <SkillTabEmpty title="Nothing has changed yet.">
          <p>
            SkillBundle began recording edits to skill files in August 2026, and
            this one has not changed since. When it does, the edit lands here as
            a diff against the version before it.
          </p>
        </SkillTabEmpty>
      }
    />
  );
}

/** The History tab's loading skeleton: its route's `pendingComponent`, and the
 *  tab body in `SkillLayoutPending` (src/lib/skill-routes.tsx). */
export function SkillHistoryTabSkeleton() {
  return (
    <div className="mt-8">
      {/* Drawn through the real section component so the border, spacing and
          heading scale cannot drift from the page's. Header and description
          are real text: neither depends on the skill's data. */}
      <SkillSection
        id="history"
        title="History"
        titleHidden
        summary={<Skeleton className="h-4 w-44" />}
        rule={false}
        description="Edits SkillBundle has recorded since it began tracking this file, which is not the same as when the skill was published. Not written by the skill's author."
      >
        <div className="space-y-3">
          <Skeleton className="h-4 w-full max-w-md" />
          <Skeleton className="h-4 w-full max-w-sm" />
          <Skeleton className="h-4 w-full max-w-lg" />
        </div>
      </SkillSection>
    </div>
  );
}

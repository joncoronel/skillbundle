import "server-only";
import { notFound } from "next/navigation";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { SkillSection } from "@/components/skill-section";
import { SkillStatsLive } from "@/components/skill-stats-live";
import { loadSkill } from "@/lib/skill-cache";

/**
 * The Stats tab's body: the full install history chart, promoted from the
 * dialog the record card used to open. The dialog capped it at 672px and made
 * it a detour; here it gets the whole page width and a URL.
 *
 * Full width, unlike the History and Security panes, which cap at a reading
 * measure. A chart is not prose: it has no line length to protect, more width
 * is more resolution, and at 768px under a 1152px tab strip the pane read as
 * a column with a hole beside it.
 *
 * The figure row above the chart repeats the record card's numbers on purpose —
 * this tab has no sidebar, so the totals the chart illustrates have to live on
 * the page — plus the one number the card deliberately leaves out: install
 * rank. The card's comment argues rank answers a leaderboard question rather
 * than a "should I depend on this" one, which is exactly what makes it belong
 * here and not there.
 */
export async function SkillStatsTab({
  source,
  skillId,
}: {
  source: string;
  skillId: string;
}) {
  const skill = await loadSkill(source, skillId);
  if (!skill) notFound();

  return (
    <SkillSection
      id="stats"
      title="Installs"
      rule={false}
      description="Cumulative total and daily installs, recorded once a day from skills.sh."
      className="mt-8"
    >
      {/* The numbers load live in the browser, so this cached page isn't
          rebuilt every day they move (lib/skill-cache.ts). */}
      <SkillStatsLive
        source={source}
        skillId={skillId}
        fallbackInstalls={skill.installs}
        isGitHubOnly={skill.isGitHubOnly ?? false}
      />
    </SkillSection>
  );
}

/** Suspense fallback and `loading.tsx` body for the Stats tab. */
export function SkillStatsTabSkeleton() {
  return (
    <SkillSection
      id="stats"
      title="Installs"
      rule={false}
      description="Cumulative total and daily installs, recorded once a day from skills.sh."
      className="mt-8"
    >
      <div className="flex flex-wrap gap-x-10 gap-y-4">
        {[0, 1].map((figure) => (
          <div key={figure}>
            <Skeleton className="h-3 w-14" />
            <Skeleton className="mt-2 h-6 w-20" />
          </div>
        ))}
      </div>
      <Skeleton className="mt-8 h-72 w-full" />
    </SkillSection>
  );
}

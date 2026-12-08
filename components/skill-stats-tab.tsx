import "server-only";
import { notFound } from "next/navigation";
import { SkillSection } from "@/components/skill-section";
import {
  SkillStatsLive,
  StatsFiguresSkeleton,
} from "@/components/skill-stats-live";
import { SkillTabEmpty } from "@/components/skill-tab-empty";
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
    <SkillStatsTabView
      source={source}
      skillId={skillId}
      isGitHubOnly={skill.isGitHubOnly ?? false}
    />
  );
}

/** The Stats tab given its data; shared with the TanStack Start route. */
export function SkillStatsTabView({
  source,
  skillId,
  isGitHubOnly,
}: {
  source: string;
  skillId: string;
  isGitHubOnly: boolean;
}) {
  const skill = { isGitHubOnly };
  return (
    <SkillSection
      id="stats"
      title="Installs"
      rule={false}
      description="Cumulative total and daily installs, recorded once a day from skills.sh."
      className="mt-8"
    >
      {skill.isGitHubOnly ? (
        // Decided here, from the cached row: a GitHub-only skill has no
        // install counts, so there is nothing to load and no skeleton to show.
        <SkillTabEmpty title="No install counts for this skill.">
          <p>
            It is available only on GitHub, not through the skills.sh API, and
            skills.sh is where install counts come from. There is nothing to
            record until it is listed there.
          </p>
        </SkillTabEmpty>
      ) : (
        // The numbers load in the browser (hooks/use-live-insights.ts), so
        // this cached page isn't rebuilt every day they move.
        <SkillStatsLive source={source} skillId={skillId} />
      )}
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
      <StatsFiguresSkeleton />
    </SkillSection>
  );
}

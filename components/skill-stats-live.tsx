"use client";

import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { SkillTabEmpty } from "@/components/skill-tab-empty";
import { InstallChart } from "@/components/skill-install-chart";
import { InstallSparklineGhost } from "@/components/skill-install-sparkline";
import { MIN_POINTS, intFmt, weekGain } from "@/components/skill-chart-shared";
import { formatInstalls } from "@/lib/utils";
import { useLiveInsights } from "@/hooks/use-live-insights";

/**
 * The Stats tab's figures and chart, loaded in the browser
 * (hooks/use-live-insights.ts) instead of sitting in the cached page, which
 * would rebuild it every day. A skeleton until they arrive. The server shell
 * around it is components/skill-stats-tab.tsx.
 */
export function SkillStatsLive({
  source,
  skillId,
  isGitHubOnly,
}: {
  source: string;
  skillId: string;
  isGitHubOnly: boolean;
}) {
  const insights = useLiveInsights(source, skillId);
  if (!insights) return <StatsFiguresSkeleton />;
  const { installs, installRank, snapshots } = insights;
  const hasChart = snapshots.length >= MIN_POINTS;
  const gain = weekGain(snapshots);
  // GitHub-only rows carry `installs: 0` (convex/githubOnly.ts), a placeholder
  // rather than a count, so the figures are gated on the flag as well as on
  // null. An orphaned row (a `skills` row with no `skillSummaries` mirror)
  // reports null and is NOT GitHub-only; it gets neutral copy, not the
  // "only on GitHub" explanation.
  const hasCount = installs != null && !isGitHubOnly;

  return (
    <>
      {hasCount && (
        <dl className="flex flex-wrap gap-x-10 gap-y-4">
          <StatFigure label="Total">{formatInstalls(installs)}</StatFigure>
          <StatFigure label="Past 7 days">
            {gain != null ? (
              <span className="text-success-foreground">+{intFmt(gain)}</span>
            ) : snapshots.length < MIN_POINTS ? (
              // Not measured yet, which is different from measured at zero.
              <span className="text-muted-foreground">Not yet</span>
            ) : (
              <span className="text-muted-foreground">No change</span>
            )}
          </StatFigure>
          {installRank != null && (
            <StatFigure label="Rank">#{intFmt(installRank)}</StatFigure>
          )}
        </dl>
      )}

      <div className={hasCount ? "mt-8" : undefined}>
        {isGitHubOnly ? (
          <SkillTabEmpty title="No install counts for this skill.">
            <p>
              It is available only on GitHub, not through the skills.sh API, and
              skills.sh is where install counts come from. There is nothing to
              record until it is listed there.
            </p>
          </SkillTabEmpty>
        ) : hasChart ? (
          <InstallChart insights={insights} />
        ) : installs == null ? (
          <SkillTabEmpty title="No install count recorded yet.">
            <p>
              skills.sh has not reported a count for this skill. SkillBundle
              checks daily, and the figures and chart appear here once it does.
            </p>
          </SkillTabEmpty>
        ) : (
          <SkillTabEmpty title="Recording daily.">
            {/* The same ghost trend the record card shows before it has a
                line: a stand-in for where the chart will live, not a chart. */}
            <div className="max-w-xs">
              <InstallSparklineGhost />
            </div>
            <p>
              skills.sh only exposes a point-in-time count, so SkillBundle
              snapshots it once a day and rebuilds the history from those. The
              chart appears with the second snapshot, and the trend fills in
              from there.
            </p>
          </SkillTabEmpty>
        )}
      </div>
    </>
  );
}

function StatFigure({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1.5 text-2xl leading-none font-semibold text-foreground tabular-nums">
        {children}
      </dd>
    </div>
  );
}

/**
 * The figures row and chart, as placeholders. Shared by the tab's loading
 * skeleton (components/skill-stats-tab.tsx) and the wait for the numbers above,
 * so the two are the same element.
 */
export function StatsFiguresSkeleton() {
  return (
    <>
      <div className="flex flex-wrap gap-x-10 gap-y-4">
        {[0, 1].map((figure) => (
          <div key={figure}>
            <Skeleton className="h-3 w-14" />
            <Skeleton className="mt-2 h-6 w-20" />
          </div>
        ))}
      </div>
      <Skeleton className="mt-8 h-72 w-full" />
    </>
  );
}

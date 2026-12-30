import { Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight02Icon, GitCompareIcon } from "@hugeicons/core-free-icons";
import Link from "@/components/link";
import { AuditPill } from "@/components/audit-status";
import { Spark, useEarlySpark } from "@/components/charts/load";
import {
  CopyCommand,
  CopyCommandSkeleton,
  NoCommand,
} from "@/components/copy-command";
import { MIN_POINTS, weekGain } from "@/components/skill-chart-shared";
import type { SkillData } from "@/components/skill-row";
import { Button } from "@/components/ui/cubby-ui/button";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { useLiveInsights } from "@/hooks/use-live-insights";
import { useWellKnownIndexes } from "@/hooks/use-well-known-indexes";
import { compareHref } from "@/lib/compare";
import {
  buildSkillInstallCommand,
  uncoveredReason,
} from "@/lib/install-commands";
import { auditsQuery } from "@/lib/live-queries";
import { skillHref } from "@/lib/skill-urls";
import { cn, formatDate } from "@/lib/utils";

/** What a row opens to: enough to decide without leaving the list. */
export function QuickLook({
  id,
  skill,
  isOpen,
}: {
  id: string;
  skill: SkillData;
  isOpen: boolean;
}) {
  // Kept once opened, so closing has something to close over.
  const [wasOpened, setWasOpened] = useState(false);
  if (isOpen && !wasOpened) setWasOpened(true);
  return (
    <div
      id={id}
      role="region"
      aria-label={`${skill.name}, quick look`}
      className={cn(
        "grid transition-[grid-template-rows,visibility,opacity,margin] duration-300 ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none",
        isOpen
          ? "visible grid-rows-[1fr] opacity-100"
          : "invisible grid-rows-[0fr] opacity-0",
        // Up over the row's own line of description, which it takes the place of.
        isOpen && skill.description && "sm:-mt-6",
      )}
    >
      <div className="min-h-0 overflow-hidden">
        {wasOpened && <Look skill={skill} />}
      </div>
    </div>
  );
}

function Look({ skill }: { skill: SkillData }) {
  const { source, skillId } = skill;
  const ref = { source, skillId };
  const { data: insights, failed } = useLiveInsights(source, skillId);
  const audits = useQuery(auditsQuery(ref));
  const { indexes, pending } = useWellKnownIndexes([ref]);
  const command = buildSkillInstallCommand(source, skillId, indexes);
  const gain = insights && weekGain(insights.snapshots);
  useEarlySpark();

  return (
    <div className="grid gap-x-10 gap-y-5 px-4 pt-1 pb-5 sm:px-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col">
        <p className="line-clamp-5 max-w-[68ch] text-sm leading-relaxed">
          {skill.description ?? "This skill has no description."}
        </p>
        <div className="mt-4 mb-5 flex min-h-16 flex-wrap content-start items-center gap-2 sm:min-h-7">
          {audits.isPending ? (
            <Skeleton className="h-7 w-64 rounded-full" />
          ) : audits.data?.length ? (
            audits.data.map((a) => (
              <AuditPill key={a.slug} status={a.status} isRaised>
                {a.provider}
              </AuditPill>
            ))
          ) : (
            <span className="text-sm text-muted-foreground">
              {audits.isError
                ? "The security audits didn’t load."
                : "Nobody has audited this skill yet."}
            </span>
          )}
        </div>
        <div className="mt-auto">
          {pending ? (
            <CopyCommandSkeleton className="bg-surface-3" />
          ) : command ? (
            <CopyCommand command={command} className="bg-surface-3" />
          ) : (
            <NoCommand
              source={source}
              skillId={skillId}
              reason={uncoveredReason(source, indexes)}
              className="bg-surface-3"
            />
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-col justify-between gap-4 lg:pt-4">
        <div>
          <p className="flex min-h-5 items-baseline justify-between gap-4 text-sm">
            <span className="text-muted-foreground">Last 7 days</span>
            {insights ? (
              <span className="font-semibold tabular-nums">
                {gain ? `+${gain.toLocaleString("en-US")}` : "No new installs"}
              </span>
            ) : failed ? (
              "Didn’t load"
            ) : (
              <Skeleton className="h-4 w-16" />
            )}
          </p>
          <div className="h-21">
            {insights && insights.snapshots.length >= MIN_POINTS ? (
              <Suspense>
                <Spark snapshots={insights.snapshots} />
              </Suspense>
            ) : null}
          </div>
          <p className="flex min-h-5 items-baseline justify-between gap-4 text-sm">
            <span className="text-muted-foreground">Last changed</span>
            {insights ? (
              <span className="font-semibold">
                {insights.contentUpdatedAt
                  ? formatDate(insights.contentUpdatedAt)
                  : "No changes seen"}
              </span>
            ) : failed ? (
              "Didn’t load"
            ) : (
              <Skeleton className="h-4 w-24" />
            )}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button
            nativeButton={false}
            variant="secondary"
            render={<Link href={compareHref([ref])} />}
            leadingIcon={
              <HugeiconsIcon icon={GitCompareIcon} strokeWidth={2.2} />
            }
          >
            Compare
          </Button>
          <Button
            nativeButton={false}
            render={<Link href={skillHref(source, skillId)} />}
            trailingIcon={
              <HugeiconsIcon icon={ArrowRight02Icon} strokeWidth={2.2} />
            }
          >
            Full page
          </Button>
        </div>
      </div>
    </div>
  );
}

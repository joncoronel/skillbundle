import {
  Suspense,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useQueryState } from "nuqs";
import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import type { SkillAudits, SkillDetail } from "@/lib/catalog-types";
import Link from "@/components/link";
import { AuditPill } from "@/components/audit-status";
import {
  COMPARE_COLORS,
  CompareChart,
  useEarlyCompareChart,
  type CompareSeries,
} from "@/components/charts/load";
import { CopyTextButton } from "@/components/copy-command";
import { MarkdownContent } from "@/components/markdown-content";
import { MIN_POINTS, weekGain } from "@/components/skill-chart-shared";
import { EmptyList } from "@/components/skill-list";
import { PageHeader } from "@/components/page";
import { OfficialMark } from "@/components/official-mark";
import { AddButton, SLAB } from "@/components/skill-row";
import { Button } from "@/components/ui/cubby-ui/button";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { useWellKnownIndexes } from "@/hooks/use-well-known-indexes";
import {
  compareHref,
  MAX_COMPARE_SKILLS,
  refKey,
  type SkillRef,
} from "@/lib/compare";
import {
  buildSkillInstallCommand,
  type WellKnownIndexes,
} from "@/lib/install-commands";
import {
  auditsQuery,
  compareInsightsQuery,
  skillQuery,
} from "@/lib/live-queries";
import { compareSkillsParser } from "@/lib/search-params";
import { skillHref } from "@/lib/skill-urls";
import { cn, formatDate } from "@/lib/utils";
import { CATEGORY_LABELS, isCategoryKey } from "@shared/categories";
import { ComparePickerSheet } from "./compare-picker";

/** One skill's column: what has loaded of it so far. */
type Column = {
  ref: SkillRef;
  key: string;
  name: string;
  color: string;
  /** Undefined while it loads, null when there is no such skill. */
  skill: SkillDetail | null | undefined;
  failed: boolean;
  audits: SkillAudits | null | undefined;
  auditsFailed: boolean;
  installs: number | null | undefined;
  rank: number | null | undefined;
  gain: number | null | undefined;
};

export function CompareContent() {
  const [refs, setRefs] = useQueryState("skills", compareSkillsParser);
  // Above everything, so it stays open while columns come and go behind it.
  const [isPicking, setPicking] = useState(false);

  // The last answer stays while the next loads, so adding a skill moves the chart
  // rather than replacing it.
  const insights = useQuery({
    ...compareInsightsQuery(refs),
    placeholderData: keepPreviousData,
    enabled: refs.length > 0,
  });
  const skills = useQueries({ queries: refs.map((ref) => skillQuery(ref)) });
  const audits = useQueries({ queries: refs.map((ref) => auditsQuery(ref)) });
  const { indexes } = useWellKnownIndexes(refs);
  useEarlyCompareChart();

  const found = useMemo(
    () => new Map(insights.data?.skills.map((s) => [refKey(s), s])),
    [insights.data],
  );
  const columns: Column[] = refs.map((ref, i) => {
    const numbers = found.get(refKey(ref));
    return {
      ref,
      key: refKey(ref),
      name: skills[i].data?.name ?? ref.skillId,
      color: COMPARE_COLORS[i],
      skill: skills[i].data,
      failed: skills[i].isLoadingError,
      audits: audits[i].data,
      auditsFailed: audits[i].isLoadingError,
      installs: insights.isLoadingError ? null : numbers?.installs,
      rank: insights.isLoadingError ? null : numbers?.installRank,
      gain: insights.isLoadingError
        ? null
        : numbers && weekGain(numbers.snapshots),
    };
  });
  const series: CompareSeries[] = useMemo(
    () =>
      refs.flatMap((ref, i) => {
        const s = found.get(refKey(ref));
        return s && s.snapshots.length >= MIN_POINTS
          ? [
              {
                key: refKey(ref),
                name: s.name,
                color: COMPARE_COLORS[i],
                snapshots: s.snapshots,
              },
            ]
          : [];
      }),
    [refs, found],
  );

  const remove = (source: string, skillId: string) => {
    const next = refs.filter(
      (r) => r.source !== source || r.skillId !== skillId,
    );
    // Null takes the parameter away altogether.
    void setRefs(next.length > 0 ? next : null);
  };
  const add = ({ source, skillId }: SkillRef) => {
    const isIn = refs.some((r) => r.source === source && r.skillId === skillId);
    if (isIn || refs.length >= MAX_COMPARE_SKILLS) return;
    void setRefs([...refs, { source, skillId }]);
  };

  return (
    <>
      <PageHeader
        title="Compare skills"
        actions={
          refs.length > 0 && (
            <>
              <CopyTextButton
                text={() => location.origin + compareHref(refs)}
                label="Copy link"
                variant="secondary"
              />
              {refs.length < MAX_COMPARE_SKILLS && (
                <Button
                  onClick={() => setPicking(true)}
                  leadingIcon={
                    <HugeiconsIcon icon={Add01Icon} strokeWidth={2.4} />
                  }
                >
                  Add a skill
                </Button>
              )}
            </>
          )
        }
      >
        Installs, audits and files, for up to three skills.
      </PageHeader>
      {refs.length === 0 ? (
        <EmptyList title="Pick two or three skills">
          <p>
            You’ll see their installs on one chart, their audits side by side,
            and both files next to each other.
          </p>
          <Button
            onClick={() => setPicking(true)}
            leadingIcon={<HugeiconsIcon icon={Add01Icon} strokeWidth={2.4} />}
          >
            Add skills
          </Button>
        </EmptyList>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          <section
            aria-label="Installs over time"
            className={cn(SLAB, "min-h-[30rem] p-5 sm:p-8")}
          >
            {series.length > 0 ? (
              <div
                className={cn(
                  "transition-opacity duration-200",
                  insights.isPlaceholderData && "opacity-55",
                )}
              >
                <Suspense fallback={LOADING_CHART}>
                  <CompareChart series={series} />
                </Suspense>
              </div>
            ) : insights.isPending ? (
              LOADING_CHART
            ) : (
              <p className="text-sm text-muted-foreground">
                {insights.isLoadingError
                  ? "The install numbers didn’t load. Reload the page to try again."
                  : "There isn’t enough install history to draw yet."}
              </p>
            )}
          </section>
          <Facts
            columns={columns}
            indexes={indexes}
            onRemove={refs.length > 1 ? remove : undefined}
          />
          <Files columns={columns} />
        </div>
      )}
      <ComparePickerSheet
        open={isPicking}
        onOpenChange={setPicking}
        picks={columns.map(({ ref, name }) => ({ ...ref, name }))}
        onAdd={add}
        onRemove={remove}
      />
    </>
  );
}

const LOADING_CHART = (
  <div aria-busy="true">
    <Skeleton className="h-4 w-32" />
    <Skeleton className="mt-3 h-7 w-40" />
  </div>
);
const LOADING = <Skeleton className="h-4 w-20" />;
/** As tall as most of what comes, or the rows under it would jump. */
const LOADING_PILLS = (
  <span className="flex min-h-15 flex-wrap content-start gap-1.5">
    {[0, 1, 2].map((i) => (
      <Skeleton key={i} className="h-6 w-24 rounded-full" />
    ))}
  </span>
);
const LOADING_TEXT = (
  <span className="grid min-h-46 content-start gap-2.5">
    {["w-full", "w-11/12", "w-full", "w-4/5", "w-full", "w-3/5"].map((w, i) => (
      <Skeleton key={i} className={cn("h-3.5", w)} />
    ))}
  </span>
);
const NOTHING = <span className="text-muted-foreground">Unknown</span>;
const FAILED = <span className="text-muted-foreground">Didn’t load</span>;

/** One fact per row, one skill per column. A real table, so it reads both ways. */
function Facts({
  columns,
  indexes,
  onRemove,
}: {
  columns: Column[];
  indexes: WellKnownIndexes;
  onRemove?: (source: string, skillId: string) => void;
}) {
  const count = (n: number | null | undefined, prefix = "") =>
    n === undefined
      ? LOADING
      : n === null
        ? NOTHING
        : `${prefix}${n.toLocaleString("en-US")}`;
  const of = (
    c: Column,
    show: (skill: SkillDetail) => ReactNode,
    loading = LOADING,
  ) =>
    c.skill
      ? show(c.skill)
      : c.failed
        ? FAILED
        : c.skill === undefined
          ? loading
          : NOTHING;

  const rows: [label: string, cell: (c: Column) => ReactNode][] = [
    ["Installs", (c) => count(c.installs)],
    [
      "Last 7 days",
      (c) =>
        c.gain === null && c.installs != null ? "+0" : count(c.gain, "+"),
    ],
    ["Rank", (c) => count(c.rank, "#")],
    [
      "Security",
      (c) =>
        c.auditsFailed ? (
          FAILED
        ) : c.audits === undefined ? (
          LOADING_PILLS
        ) : c.audits?.length ? (
          <span className="flex flex-wrap gap-1.5">
            {c.audits.map((a) => (
              <AuditPill key={a.slug} status={a.status}>
                {a.provider}
              </AuditPill>
            ))}
          </span>
        ) : (
          <span className="text-muted-foreground">Not audited</span>
        ),
    ],
    [
      "Last changed",
      (c) => of(c, (s) => formatDate(s.contentUpdatedAt ?? s.createdAt)),
    ],
    [
      "Category",
      (c) =>
        of(
          c,
          (s) =>
            (s.tags ?? [])
              .filter(isCategoryKey)
              .map((key) => CATEGORY_LABELS[key])
              .join(", ") || NOTHING,
        ),
    ],
    [
      "What it does",
      (c) =>
        of(
          c,
          (s) => (
            <span className="line-clamp-8 leading-relaxed font-normal">
              {s.description ?? "It has no description."}
            </span>
          ),
          LOADING_TEXT,
        ),
    ],
    [
      "Install",
      (c) => {
        const command = buildSkillInstallCommand(
          c.ref.source,
          c.ref.skillId,
          indexes,
        );
        return (
          <span className="flex flex-wrap items-center gap-2">
            {command ? (
              <CopyTextButton
                size="sm"
                text={command}
                label="Copy command"
                accessibleName={`Copy the command for ${c.name}`}
              />
            ) : (
              NOTHING
            )}
            <AddButton skill={{ ...c.ref, name: c.name }} />
          </span>
        );
      },
    ],
  ];

  return (
    <div className={cn(SLAB, "relative min-w-0 overflow-x-auto p-2 sm:p-4")}>
      <table
        className="w-full table-fixed border-collapse text-left text-sm"
        style={
          {
            minWidth: `${columns.length * 12}rem`,
          } as CSSProperties
        }
      >
        <colgroup>
          <col className="w-32 max-md:hidden" />
          {columns.map((c) => (
            <col key={c.key} />
          ))}
        </colgroup>
        <thead>
          <tr className="align-top">
            <td className="max-md:hidden" />
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className="px-3 pt-3 pb-5 font-normal sm:px-4"
              >
                <span
                  aria-hidden="true"
                  className="mb-3 block h-1.5 w-10 rounded-full"
                  style={{ background: c.color }}
                />
                <span className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <Link
                      href={skillHref(c.ref.source, c.ref.skillId)}
                      data-title={skillHref(c.ref.source, c.ref.skillId)}
                      className="block w-fit text-title wrap-anywhere underline-offset-4 hover:underline"
                    >
                      {c.name}
                    </Link>
                    <span className="mt-0.5 flex items-center gap-1.5 text-muted-foreground">
                      <span className="truncate">{c.ref.source}</span>
                      {c.skill?.curatedOwner && (
                        <OfficialMark owner={c.skill.curatedOwner} />
                      )}
                    </span>
                    {c.skill === null && (
                      <span className="mt-2 block text-warning-foreground">
                        We don’t have this skill. It may have been renamed or
                        removed.
                      </span>
                    )}
                  </span>
                  {onRemove && (
                    <Button
                      variant="ghost"
                      size="icon_sm"
                      aria-label={`Remove ${c.name}`}
                      onClick={() => onRemove(c.ref.source, c.ref.skillId)}
                    >
                      <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2.2} />
                    </Button>
                  )}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, cell]) => (
            <tr key={label} className="border-t border-border align-top">
              <th
                scope="row"
                className="px-4 py-4 font-normal text-muted-foreground max-md:hidden"
              >
                {label}
              </th>
              {columns.map((c) => (
                <td
                  key={c.key}
                  className="px-3 py-4 font-semibold tabular-nums sm:px-4"
                >
                  {/* On a phone the names have no column of their own. */}
                  <span className="mb-1 block text-xs font-normal text-muted-foreground md:hidden">
                    {label}
                  </span>
                  {cell(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The files, each scrolling on its own. On a phone they are side by side to swipe. */
function Files({ columns }: { columns: Column[] }) {
  return (
    <section
      aria-label="The skill files"
      className="relative -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-6 sm:-mx-6 sm:px-6 md:mx-0 md:grid md:auto-cols-fr md:grid-flow-col md:gap-4 md:overflow-visible md:p-0"
    >
      {columns.map((c) => (
        <article
          key={c.key}
          className={cn(
            SLAB,
            "w-[86vw] shrink-0 snap-center p-5 md:w-auto md:shrink",
          )}
        >
          <h2 className="mb-3 flex items-center gap-2.5 font-semibold">
            <span
              aria-hidden="true"
              className="h-1.5 w-5 shrink-0 rounded-full"
              style={{ background: c.color }}
            />
            <span className="truncate">{c.name}’s file</span>
          </h2>
          <div
            tabIndex={0}
            role="region"
            aria-label={`${c.name}’s file`}
            className="-mx-2 h-[min(70vh,46rem)] overflow-y-auto mask-[linear-gradient(#000_calc(100%-3rem),transparent)] px-2 pb-10 focus-visible:outline-2 focus-visible:outline-ring"
          >
            {c.skill?.content ? (
              <MarkdownContent
                baseUrl={c.skill.skillMdUrl ?? null}
                surface="card"
              >
                {c.skill.content}
              </MarkdownContent>
            ) : c.skill === undefined && !c.failed ? (
              <div className="space-y-3" aria-busy="true">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {c.failed
                  ? "This file didn’t load. Reload the page to try again."
                  : "We couldn’t read a file for this skill."}
              </p>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}

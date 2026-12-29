import { memo, useCallback, useMemo, useRef, useState } from "react";
import { barY, defineChart, dot, lineY } from "@tanstack/charts";
import { focusGuideX } from "@tanstack/charts/focus/guide";
import { scaleUtc } from "d3-scale";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { Chart } from "@tanstack/charts/react/core";
import type { SkillInsights, SkillVersion } from "@/lib/catalog-types";
import { Glide } from "./glide";
import { DayCaption, CountingNumber } from "./readout";
import {
  dayLabel,
  dayLabelAt,
  dayLabelLong,
  dayWindow,
  intFmt,
  seriesSummary,
} from "@/components/skill-chart-shared";
import {
  axisCounts,
  calendarTicks,
  CHART_HOST_STYLE,
  CHART_THEME,
  chartMotion,
  CURSOR_MOTION,
  CURVE,
  MARGIN,
  TICK_LABELS,
  DAY_MS,
  toDays,
  type Day,
  type RangeDays,
} from "./kit";
import { RangePicker } from "./range-picker";
import "./charts.css";

const HEIGHT = 250;

/**
 * A skill's installs over time: the running total as a line, and what each day added as
 * bars under it. There is no tooltip. Pointing at a day changes the big number above the
 * chart to that day's.
 */
export function InstallChart({
  insights,
  versions,
  onOpenChange,
}: {
  insights: SkillInsights;
  /** Newest first. The days the skill's file changed are marked on the date line. */
  versions: SkillVersion[];
  onOpenChange: (versionId: string) => void;
}) {
  const days = useMemo(() => toDays(insights.snapshots), [insights.snapshots]);
  const [range, setRange] = useState<RangeDays>(90);
  const [pointed, setPointed] = useState<Day | null>(null);
  const [marked, setMarked] = useState<Day | null>(null);
  const picked = marked ?? pointed;
  const shown = useMemo(() => dayWindow(days, range), [days, range]);
  const changes = useMemo(() => changesByDay(versions), [versions]);

  const latest = days.at(-1)!;
  const total = picked?.total ?? insights.installs ?? latest.total;
  // Against the day before the window, which `dayWindow` keeps as the first one.
  const gained = picked
    ? picked.gained
    : Math.max(0, latest.total - shown[0].total);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <p className="text-[2.5rem] leading-none font-bold tabular-nums">
            <CountingNumber value={intFmt(total)} />
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            <span className="font-semibold text-foreground tabular-nums">
              +{intFmt(gained)}
            </span>{" "}
            <DayCaption
              isPointing={picked !== null}
              value={
                picked
                  ? `on ${dayLabelLong(picked.day)}${
                      marked
                        ? " · click to see what changed"
                        : changes.has(picked.day)
                          ? " · file changed"
                          : ""
                    }`
                  : `since ${dayLabel(shown[0].day)}`
              }
            />
          </p>
        </div>
        <RangePicker value={range} onChange={setRange} recorded={days.length} />
      </div>
      <div className="chart-draw relative mt-4">
        <Glide height={HEIGHT} lines={1}>
          <Plot days={shown} anchor={latest.date} onPick={setPointed} />
        </Glide>
        <ChangeMarks
          // New ones for a new range, so they come in with it.
          key={range}
          days={shown}
          changes={changes}
          picked={picked}
          onPoint={setMarked}
          onOpen={onOpenChange}
        />
      </div>
      <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-0.75 w-4 rounded-full bg-foreground"
          />
          Total installs
        </span>
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-3 w-1.5 rounded-full bg-foreground/25"
          />
          New each day
        </span>
        {shown.some((d) => changes.has(d.day)) && (
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full bg-foreground"
            />
            File changed
          </span>
        )}
      </p>
    </div>
  );
}

/** The newest edit of each day that had one. The first copy we saw isn't an edit. */
function changesByDay(versions: SkillVersion[]): Map<string, string> {
  const byDay = new Map<string, string>();
  for (const v of versions.slice(0, -1)) {
    // The same UTC day the installs are counted under.
    const day = new Date(v.changedAt).toISOString().slice(0, 10);
    if (!v.isBaseline && !byDay.has(day)) byDay.set(day, v.versionId);
  }
  return byDay;
}

/** The dates a chart of these days runs between: half a day more than the last, which is
 *  the newest day's bar. */
const dateSpan = (days: Day[]) =>
  [days[0].date, new Date(days.at(-1)!.date.getTime() + DAY_MS / 2)] as const;

/** The width of the plot, as CSS for something laid over the chart. */
const PLOT_WIDTH = `(100% - ${MARGIN.left + MARGIN.right}px)`;

/**
 * A dot on the date line for each day the skill's file changed. Pointing at one reads that
 * day, and pressing it opens the change.
 *
 * Not in the tab order: there can be dozens, and the list of changes has them all.
 */
function ChangeMarks({
  days,
  changes,
  picked,
  onPoint,
  onOpen,
}: {
  days: Day[];
  changes: Map<string, string>;
  picked: Day | null;
  onPoint: (day: Day | null) => void;
  onOpen: (versionId: string) => void;
}) {
  const [start, end] = dateSpan(days).map((d) => d.getTime());
  const marks = days
    .filter((d) => changes.has(d.day))
    .map((day) => ({ day, at: (day.date.getTime() - start) / (end - start) }));
  return marks.map(({ day, at }, i) => {
    // As wide as a finger needs, unless that would cover the next one.
    const room = Math.min(
      at - (marks[i - 1]?.at ?? -1),
      (marks[i + 1]?.at ?? 2) - at,
    );
    return (
      <button
        key={day.day}
        type="button"
        tabIndex={-1}
        aria-label={`The file changed on ${dayLabelLong(day.day)}. See what changed`}
        data-on={picked?.day === day.day || undefined}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") onPoint(day);
        }}
        onPointerLeave={() => onPoint(null)}
        onClick={() => {
          onPoint(null);
          onOpen(changes.get(day.day)!);
        }}
        className="group/mark absolute grid h-6 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center transition-opacity duration-300 motion-reduce:transition-none starting:opacity-0"
        style={{
          top: HEIGHT - MARGIN.bottom + 7,
          left: `calc(${MARGIN.left}px + ${PLOT_WIDTH} * ${at})`,
          width: `min(1.5rem, ${PLOT_WIDTH} * ${room})`,
        }}
      >
        {/* Up to the line, as the pointer's own is over the rest of the chart. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-1/2 left-1/2 hidden border-l border-dashed border-foreground/25 group-hover/mark:block"
          style={{ height: HEIGHT - MARGIN.bottom - MARGIN.top + 7 }}
        />
        <span
          aria-hidden="true"
          className="relative size-1.5 rounded-full bg-foreground transition-[scale,background-color,box-shadow] duration-150 ease-out-cubic group-hover/mark:scale-150 group-data-on/mark:scale-150 group-data-on/mark:bg-yolk group-data-on/mark:shadow-[0_0_0_1px_var(--foreground)] motion-reduce:transition-none"
        />
      </button>
    );
  });
}

/** Memoised apart from the number above: a new render from the parent would cut the
 *  cursor's movement short. */
const Plot = memo(function Plot({
  days,
  anchor,
  onPick,
}: {
  days: Day[];
  anchor: Date;
  onPick: (day: Day | null) => void;
}) {
  const definition = useMemo(() => {
    const totals = days.map((d) => d.total);
    const low = Math.min(...totals);
    const high = Math.max(...totals);
    // A total barely moves next to its own size, so the axis starts near the lowest day
    // and says so in its labels. That is also why the line has no fill under it.
    const span = Math.max(high - low, high * 0.02, 4);
    const ticks = scaleLinear()
      .domain([low, low + span])
      .ticks(3);
    const mostGained = Math.max(1, ...days.map((d) => d.gained));

    return defineChart(({ width }: { width: number }) => ({
      marks: [
        // Not the first day: it's the one the range is counted from, so what it added
        // isn't in the total above.
        barY(days.slice(1), {
          id: "gained",
          x: "date",
          // A day that added nothing is a flat line, or it reads as a day we missed.
          y: (d) => Math.max(d.gained, mostGained * 0.04),
          yScale: "gained",
          z: () => "gained",
          fill: "color-mix(in oklab, var(--foreground) 13%, transparent)",
          fillOpacity: 1,
          radius: days.length <= 8 ? 10 : 5,
          // All at once. By default they come in one after another, which leaves a hole
          // in the middle when the range changes.
          motion: ({ phase }) =>
            phase === "exit"
              ? { transition: { type: "tween", duration: 120 } }
              : { delay: 0 },
          states: [
            {
              when: { focus: "group" as const },
              style: { fill: "var(--yolk)" },
            },
          ],
        }),
        lineY(days, {
          id: "total",
          x: "date",
          y: "total",
          z: () => "total",
          curve: CURVE,
          stroke: "var(--foreground)",
          strokeWidth: 3,
        }),
        dot(days.slice(-1), {
          id: "latest",
          x: "date",
          y: "total",
          z: () => "latest",
          r: 6,
          fill: "var(--yolk)",
          stroke: "var(--foreground)",
          strokeWidth: 3,
          // The line jumps to a new range, so the dot at its end does too.
          motion: false,
        }),
        focusGuideX(days, {
          id: "cursor",
          x: "date",
          y: "total",
          xRule: { stroke: "var(--foreground)", strokeOpacity: 0.25 },
          marker: {
            radius: 5,
            fill: "var(--foreground)",
            stroke: "var(--card)",
            strokeWidth: 3,
          },
          motion: CURSOR_MOTION,
        }),
      ],
      scales: {
        x: {
          scale: scaleUtc().domain(dateSpan(days)),
          axis: {
            line: false,
            ticks: {
              size: 0,
              padding: 14,
              format: dayLabelAt,
              values: calendarTicks(
                days[0].date,
                days.at(-1)!.date,
                anchor,
                width < 480 ? 3 : 6,
              ),
            },
            tickLabels: TICK_LABELS,
          },
        },
        y: {
          // The bottom third belongs to the bars.
          scale: scaleLinear().domain([low - span * 0.55, low + span * 1.1]),
          grid: true,
          axis: {
            line: false,
            ticks: {
              size: 0,
              padding: 10,
              values: ticks,
              format: axisCounts(ticks),
            },
            tickLabels: TICK_LABELS,
          },
        },
        gained: {
          channel: "y" as const,
          scale: scaleLinear().domain([0, mostGained * 3.6]),
          axis: false as const,
          grid: false,
        },
      },
      margin: MARGIN,
      theme: CHART_THEME,
      focus: "group-x" as const,
      maxFocusDistance: Number.POSITIVE_INFINITY,
      focusRing: false,
    }));
  }, [days, anchor]);

  // It also fires when nothing moved, which would loop.
  const last = useRef<string | null>(null);
  const handleFocus = useCallback(
    (point: { datum: Day } | null) => {
      const day = point?.datum ?? null;
      if ((day?.day ?? null) === last.current) return;
      last.current = day?.day ?? null;
      onPick(day);
    },
    [onPick],
  );

  return (
    <Chart
      definition={definition}
      renderer={chartMotion}
      style={CHART_HOST_STYLE}
      height={HEIGHT}
      initialWidth={760}
      ariaLabel={`Installs ${seriesSummary(
        days.map((d) => ({ day: d.day, installs: d.total })),
      )}.`}
      onFocusChange={handleFocus}
    />
  );
});

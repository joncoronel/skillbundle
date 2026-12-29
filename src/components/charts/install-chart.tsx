import { memo, useCallback, useMemo, useRef, useState } from "react";
import { barY, defineChart, dot, lineY } from "@tanstack/charts";
import { focusGuideX } from "@tanstack/charts/focus/guide";
import { scaleUtc } from "d3-scale";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { Chart } from "@tanstack/charts/react/core";
import type { SkillInsights } from "@/lib/catalog-types";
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
  toDays,
  type Day,
  type RangeDays,
} from "./kit";
import { RangePicker } from "./range-picker";
import "./charts.css";

const HEIGHT = 320;

/**
 * A skill's installs over time: the running total as a line, and what each day added as
 * bars under it. There is no tooltip. Pointing at a day changes the big number above the
 * chart to that day's.
 */
export function InstallChart({ insights }: { insights: SkillInsights }) {
  const days = useMemo(() => toDays(insights.snapshots), [insights.snapshots]);
  const [range, setRange] = useState<RangeDays>(90);
  const [picked, setPicked] = useState<Day | null>(null);
  const shown = useMemo(() => dayWindow(days, range), [days, range]);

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
          <p className="text-[clamp(2.5rem,6vw,3.75rem)] leading-none font-bold tabular-nums">
            <CountingNumber value={intFmt(total)} />
          </p>
          <p className="mt-2.5 text-sm text-muted-foreground">
            <span className="font-semibold text-foreground tabular-nums">
              +{intFmt(gained)}
            </span>{" "}
            <DayCaption
              isPointing={picked !== null}
              value={
                picked
                  ? `on ${dayLabelLong(picked.day)}`
                  : `since ${dayLabel(shown[0].day)}`
              }
            />
          </p>
        </div>
        <RangePicker value={range} onChange={setRange} recorded={days.length} />
      </div>
      <div className="chart-draw mt-6">
        <Glide height={HEIGHT} lines={1}>
          <Plot days={shown} anchor={latest.date} onPick={setPicked} />
        </Glide>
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
      </p>
    </div>
  );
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
        barY(days, {
          id: "gained",
          x: "date",
          y: "gained",
          yScale: "gained",
          z: () => "gained",
          fill: "color-mix(in oklab, var(--foreground) 13%, transparent)",
          fillOpacity: 1,
          radius: 5,
          maxThickness: 22,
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
          scale: scaleUtc().domain([days[0].date, days.at(-1)!.date]),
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
            tickLabels: { fontSize: 13 },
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
            tickLabels: { fontSize: 13 },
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

import { memo, useCallback, useMemo, useState } from "react";
import { defineChart, dot, lineY } from "@tanstack/charts";
import { focusGuideX } from "@tanstack/charts/focus/guide";
import { scaleUtc } from "d3-scale";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { Chart } from "@tanstack/charts/react/core";
import type { CompareSeries } from "./load";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/cubby-ui/toggle-group";
import {
  dayLabelAt,
  dayLabelLong,
  intFmt,
  seriesSummary,
} from "@/components/skill-chart-shared";
import {
  axisCounts,
  calendarTicks,
  CHART_HOST_STYLE,
  CHART_FRAME,
  chartMotion,
  CURSOR_MOTION,
  CURVE,
  DAY_MS,
  TICK_LABELS,
  toDays,
  useDayFocus,
  type RangeDays,
} from "./kit";
import { RangePicker } from "./range-picker";
import { Glide } from "./glide";
import { DayCaption, CountingNumber } from "./readout";
import "./charts.css";

const HEIGHT = 340;

type Mode = "total" | "growth";
type Point = { key: string; day: string; date: Date; value: number };

const growthFmt = new Intl.NumberFormat("en-US", {
  style: "percent",
  signDisplay: "exceptZero",
  maximumFractionDigits: 1,
}).format;

/**
 * Up to three skills' installs on one chart. "Growth" starts every line at zero percent,
 * because next to a skill a hundred times its size, a small one is a flat line. Pointing
 * at a day changes the numbers in the legend to that day's.
 */
export function CompareChart({ series }: { series: CompareSeries[] }) {
  const [range, setRange] = useState<RangeDays>(90);
  const [mode, setMode] = useState<Mode>("total");
  const [day, setDay] = useState<string | null>(null);

  const recorded = Math.max(...series.map((s) => s.snapshots.length));
  const { points, last } = useMemo(() => {
    const ends = series
      .map((s) => s.snapshots.at(-1)?.day)
      .filter((d) => d !== undefined)
      .sort();
    const lastDay = ends.at(-1)!;
    const from = Date.parse(lastDay) - range * DAY_MS;
    return {
      last: lastDay,
      points: series.flatMap(({ key, snapshots }) => {
        const days = toDays(snapshots.filter((s) => Date.parse(s.day) >= from));
        const start = days[0]?.total || 1;
        return days.map((d): Point => ({
          key,
          day: d.day,
          date: d.date,
          value: mode === "total" ? d.total : ((d.total - start) / start) * 100,
        }));
      }),
    };
  }, [series, range, mode]);

  const at = day ?? last;
  const onDay = useCallback(
    (point: Point | null) => setDay(point?.day ?? null),
    [],
  );

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
        <ul className="flex flex-wrap gap-x-10 gap-y-4">
          {series.map((s) => {
            const point = points.findLast(
              (p) => p.key === s.key && p.day <= at,
            );
            return (
              <li key={s.key} className="min-w-0">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <span
                    aria-hidden="true"
                    className="h-1 w-4 rounded-full"
                    style={{ background: s.color }}
                  />
                  <span className="truncate">{s.name}</span>
                </p>
                <p className="mt-1 text-[1.625rem] leading-none font-bold tabular-nums">
                  {point ? (
                    <CountingNumber
                      value={
                        mode === "total"
                          ? intFmt(point.value)
                          : growthFmt(point.value / 100)
                      }
                    />
                  ) : (
                    <span className="text-muted-foreground">No data</span>
                  )}
                </p>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap gap-2">
          <ToggleGroup
            aria-label="What to compare"
            size="sm"
            value={[mode]}
            onValueChange={(next: string[]) => {
              if (next[0]) setMode(next[0] as Mode);
            }}
          >
            <ToggleGroupItem value="total">Installs</ToggleGroupItem>
            <ToggleGroupItem value="growth">Growth</ToggleGroupItem>
          </ToggleGroup>
          <RangePicker value={range} onChange={setRange} recorded={recorded} />
        </div>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        <DayCaption
          isPointing={day !== null}
          value={
            day ? `On ${dayLabelLong(day)}` : `As of ${dayLabelLong(last)}`
          }
        />
      </p>
      <div className="chart-draw mt-4">
        <Glide height={HEIGHT} lines={series.length}>
          <Plot points={points} series={series} mode={mode} onDay={onDay} />
        </Glide>
      </div>
    </div>
  );
}

const Plot = memo(function Plot({
  points,
  series,
  mode,
  onDay,
}: {
  points: Point[];
  series: CompareSeries[];
  mode: Mode;
  onDay: (point: Point | null) => void;
}) {
  const definition = useMemo(() => {
    const times = points.map((p) => p.date.getTime());
    const start = new Date(Math.min(...times));
    const end = new Date(Math.max(...times));
    const values = points.map((p) => p.value);
    const high = Math.max(...values, mode === "growth" ? 1 : 0);
    const low = Math.min(0, ...values);
    const y = scaleLinear().domain([low, high * 1.08]);
    const ticks = y.ticks(4);
    const latest = series.flatMap((s) => {
      const point = points.findLast((p) => p.key === s.key);
      return point ? [{ ...point, color: s.color }] : [];
    });

    return defineChart(({ width }: { width: number }) => ({
      marks: [
        ...series.map((s) =>
          lineY(
            points.filter((p) => p.key === s.key),
            {
              id: s.key,
              x: "date",
              y: "value",
              z: "key",
              curve: CURVE,
              stroke: s.color,
              strokeWidth: 3,
            },
          ),
        ),
        ...latest.map((p) =>
          dot([p], {
            id: `latest:${p.key}`,
            x: "date",
            y: "value",
            z: () => `latest:${p.key}`,
            r: 5.5,
            fill: "var(--card)",
            stroke: p.color,
            strokeWidth: 3,
            // The lines jump to a new range, so the dots at their ends do too.
            motion: ({ phase }) => (phase === "update" ? undefined : false),
          }),
        ),
        focusGuideX(points, {
          id: "cursor",
          x: "date",
          y: "value",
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
          scale: scaleUtc().domain([start, end]),
          axis: {
            line: false,
            ticks: {
              size: 0,
              padding: 14,
              format: dayLabelAt,
              values: calendarTicks(start, end, end, width < 480 ? 3 : 6),
            },
            tickLabels: { ...TICK_LABELS, fontSize: 13 },
          },
        },
        y: {
          // From zero, so the lines' heights can be compared.
          scale: y,
          grid: true,
          axis: {
            line: false,
            ticks: {
              size: 0,
              padding: 10,
              values: ticks,
              format:
                mode === "total" ? axisCounts(ticks) : (n: number) => `${n}%`,
            },
            tickLabels: { ...TICK_LABELS, fontSize: 13 },
          },
        },
      },
      ...CHART_FRAME,
    }));
  }, [points, series, mode]);

  return (
    <Chart
      definition={definition}
      renderer={chartMotion}
      style={CHART_HOST_STYLE}
      height={HEIGHT}
      initialWidth={1000}
      ariaLabel={`Installs compared. ${series
        .map((s) => `${s.name} ${seriesSummary(s.snapshots)}`)
        .join(". ")}.`}
      onFocusChange={useDayFocus(onDay)}
    />
  );
});

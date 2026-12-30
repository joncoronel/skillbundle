import { useCallback, useRef } from "react";
import { d3Curve } from "@tanstack/charts/d3/shape";
import { motion } from "@tanstack/charts/motion";
import { curveMonotoneX } from "d3-shape";
import type { SkillInsights } from "@/lib/catalog-types";
import { toDate } from "@/components/skill-chart-shared";

/**
 * What the charts share: colours, motion, ranges and date ticks. docs/charts.md has the
 * rules and the traps.
 */

export const CHART_THEME = {
  foreground: "var(--foreground)",
  muted: "var(--muted-foreground)",
  grid: "var(--border)",
  // Anything else is painted as a box behind the chart.
  background: "transparent",
  palette: ["var(--foreground)"],
} as const;

/** Around the plot. `Glide` draws over the same area. */
export const MARGIN = { top: 14, right: 16, bottom: 38, left: 56 } as const;

/** What the two charts one can point at have in common. The whole plot answers, and to the
 *  nearest day. */
export const CHART_FRAME = {
  margin: MARGIN,
  theme: CHART_THEME,
  focus: "group-x",
  maxFocusDistance: Number.POSITIVE_INFINITY,
  focusRing: false,
} as const;

/** For `onFocusChange`: tells `onDay` which day is pointed at, once for each. The chart
 *  also says so when nothing moved, which would loop. */
export function useDayFocus<T extends { day: string }>(
  onDay: (datum: T | null) => void,
) {
  const last = useRef<string | null>(null);
  return useCallback(
    (point: { datum: T } | null) => {
      const day = point?.datum.day ?? null;
      if (day === last.current) return;
      last.current = day;
      onDay(point?.datum ?? null);
    },
    [onDay],
  );
}

/** The host's own text colour is what the axis labels use. */
export const CHART_HOST_STYLE = {
  color: "var(--muted-foreground)",
  // Sideways drags read the chart, up and down still scroll the page.
  touchAction: "pan-y",
} as const;

/** Soft, and it can't leave the data: other curves dip and overshoot between days. */
export const CURVE = d3Curve(curveMonotoneX);

/** Built once: a new renderer each render would restart every animation. */
export const chartMotion = motion({
  initial: false,
  transition: { type: "spring", stiffness: 320, damping: 34, mass: 1 },
});

/** The keyboard's cursor, which steps a day at a time. The pointer has `Glide`. */
export const CURSOR_MOTION = {
  transition: { type: "tween", duration: 0 },
} as const;

/** When the axis changes, the old labels are gone before the new ones come. They land on
 *  each other otherwise, and two numbers at once can't be read. */
export const TICK_LABELS = {
  fontSize: 12,
  motion: ({ phase }: { phase: "enter" | "update" | "exit" }) =>
    phase === "exit"
      ? { transition: { type: "tween" as const, duration: 60 } }
      : phase === "enter"
        ? {
            delay: 60,
            transition: { type: "tween" as const, duration: 160 },
          }
        : undefined,
};

export const RANGES = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
] as const;
export type RangeDays = (typeof RANGES)[number]["days"];

export type Day = {
  day: string;
  date: Date;
  total: number;
  /** How many more than the day before. A correction downwards counts as none. */
  gained: number;
};

/** Worked out over the whole history before any of it is cut away, so the first day
 *  shown still knows what it gained. */
export function toDays(snapshots: SkillInsights["snapshots"]): Day[] {
  return snapshots.map((s, i) => ({
    day: s.day,
    date: toDate(s.day),
    total: s.installs,
    gained: i === 0 ? 0 : Math.max(0, s.installs - snapshots[i - 1].installs),
  }));
}

/** Install counts short enough for an axis, with as many digits as it takes to say what
 *  each tick is. Being different from the others isn't enough: ticks at 1.4M and 1.6M
 *  would read 1M and 2M. */
export function axisCounts(ticks: readonly number[]): (n: number) => string {
  const split = (n: number) =>
    n >= 1_000_000
      ? ([n / 1_000_000, "M"] as const)
      : n >= 1_000
        ? ([n / 1_000, "K"] as const)
        : ([n, ""] as const);
  const digits =
    [0, 1, 2].find((d) =>
      ticks.every((t) => {
        const [value] = split(t);
        return Math.abs(Number(value.toFixed(d)) - value) < 1e-6;
      }),
    ) ?? 3;
  return (n) => {
    const [value, unit] = split(n);
    return `${Number(value.toFixed(digits))}${unit}`;
  };
}

export const DAY_MS = 86_400_000;

/**
 * Day steps a date axis is allowed to tick on. Whole weeks above a fortnight,
 * so a label never lands mid-week against its neighbours.
 */
const TICK_STEPS_DAYS = [1, 2, 3, 7, 14, 28, 56, 112] as const;

/** Backstop on the tick walk. Ten years at the widest step is 33 ticks. */
const MAX_TICKS = 512;

/**
 * Evenly spaced tick dates for a time axis, anchored to a FIXED date rather
 * than to the visible window.
 *
 * The anchor is what makes ticks animate. Anchored to the window every tick
 * takes a new date the moment either edge moves, so each is a new element with
 * a new key and the axis crossfades instead of travelling. Anchored to a fixed
 * date the same absolute dates keep being produced, so a tick that stays
 * visible keeps its identity and slides.
 *
 * Preferred over handing `count` to d3, which picks from its own ladder and can
 * propose more labels than fit, leaving `tickLabels.thin` to drop them
 * unevenly. Measured at 71 days: d3 offered weekly ticks, thinned to gaps of
 * 14, 7, 14 and 21 days.
 *
 * The one discontinuity: crossing a step boundary turns the whole set over at
 * once. That is one jump, and only on a zoom that changes the span by a factor.
 */
export function calendarTicks(
  start: Date,
  end: Date,
  anchor: Date,
  count: number,
): Date[] {
  // A malformed day makes `firstIndex` NaN, and the walk below exits only on
  // `at > end`, which NaN never satisfies: a hang inside a render rather than a
  // wrong axis. Nothing produces one today; this keeps that true.
  if (
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    !Number.isFinite(anchor.getTime())
  ) {
    return [];
  }

  const spanDays = Math.max(1, (end.getTime() - start.getTime()) / DAY_MS);
  const stepDays =
    TICK_STEPS_DAYS.find((step) => spanDays / step <= count) ??
    TICK_STEPS_DAYS[TICK_STEPS_DAYS.length - 1];
  const stepMs = stepDays * DAY_MS;

  // Walk out from the anchor rather than from the window edge, so the emitted
  // dates depend only on the anchor and the step.
  const anchorMs = anchor.getTime();
  const firstIndex = Math.ceil((start.getTime() - anchorMs) / stepMs);
  const ticks: Date[] = [];
  // Bounded as well as guarded: the step already sizes the set to `count`, so
  // this only exists so a future caller cannot turn an axis into a freeze.
  for (let i = firstIndex; ticks.length < MAX_TICKS; i++) {
    const at = anchorMs + i * stepMs;
    if (at > end.getTime()) break;
    ticks.push(new Date(at));
  }
  return ticks;
}

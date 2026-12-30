import { lazy, useEffect } from "react";
import type { SkillInsights } from "@/lib/catalog-types";

/**
 * The charts, each loaded when it's drawn. Import them from here and nowhere else: one plain
 * import puts the chart library in the file every page loads.
 */

const loadSpark = () => import("./spark");
const loadInstallChart = () => import("./install-chart");
const loadCompareChart = () => import("./compare-chart");

export const Spark = lazy(() =>
  loadSpark().then((m) => ({ default: m.Spark })),
);
export const InstallChart = lazy(() =>
  loadInstallChart().then((m) => ({ default: m.InstallChart })),
);
export const CompareChart = lazy(() =>
  loadCompareChart().then((m) => ({ default: m.CompareChart })),
);

/** Loads a chart along with the numbers it will draw, and not after them. */
const useEarly = (load: () => Promise<unknown>) =>
  // It's tried again when it's drawn, which is where a failure shows.
  useEffect(() => void load().catch(() => {}), [load]);
export const useEarlySpark = () => useEarly(loadSpark);
export const useEarlyInstallChart = () => useEarly(loadInstallChart);
export const useEarlyCompareChart = () => useEarly(loadCompareChart);

/** One per column. A skill's line wears its column's colour. */
export const COMPARE_COLORS = [
  "var(--compare-line-1)",
  "var(--compare-line-2)",
  "var(--compare-line-3)",
] as const;

export type CompareSeries = {
  key: string;
  name: string;
  color: string;
  snapshots: SkillInsights["snapshots"];
};

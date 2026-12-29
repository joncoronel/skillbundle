import { useMemo } from "react";
import { defineChart, dot, lineY } from "@tanstack/charts";
import { scaleUtc } from "d3-scale";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { Chart } from "@tanstack/charts/react/core";
import type { SkillInsights } from "@/lib/catalog-types";
import { seriesSummary } from "@/components/skill-chart-shared";
import {
  CHART_HOST_STYLE,
  CHART_THEME,
  chartMotion,
  CURVE,
  toDays,
} from "./kit";
import "./charts.css";

/** The shape of a skill's installs over three months, with the newest day marked. For
 *  Quick look, where the page's full chart would be too much. */
export function Spark({
  snapshots,
}: {
  snapshots: SkillInsights["snapshots"];
}) {
  const definition = useMemo(() => {
    const days = toDays(snapshots);
    const totals = days.map((d) => d.total);
    const low = Math.min(...totals);
    const high = Math.max(low + 1, ...totals);
    return defineChart({
      marks: [
        lineY(days, {
          id: "total",
          x: "date",
          y: "total",
          curve: CURVE,
          stroke: "var(--foreground)",
          strokeWidth: 2.5,
        }),
        dot(days.slice(-1), {
          id: "latest",
          x: "date",
          y: "total",
          r: 5,
          fill: "var(--yolk)",
          stroke: "var(--foreground)",
          strokeWidth: 2.5,
        }),
      ],
      scales: {
        x: { scale: scaleUtc().domain([days[0].date, days.at(-1)!.date]) },
        y: { scale: scaleLinear().domain([low, high]) },
      },
      guides: false,
      margin: { top: 9, right: 9, bottom: 9, left: 3 },
      theme: CHART_THEME,
      focusRing: false,
      pointer: false,
      keyboard: false,
    });
  }, [snapshots]);

  return (
    <div className="chart-draw">
      <Chart
        definition={definition}
        renderer={chartMotion}
        style={CHART_HOST_STYLE}
        height={84}
        initialWidth={320}
        ariaLabel={`Installs ${seriesSummary(snapshots)}.`}
      />
    </div>
  );
}

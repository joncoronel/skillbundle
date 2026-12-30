import { useRef, type PointerEvent, type ReactNode } from "react";
import { MARGIN } from "./kit";

/** Where a line is at `x`, or null where it isn't drawn. A chart line only goes right. */
function pointAt(path: SVGPathElement, x: number): DOMPoint | null {
  let from = 0;
  let to = path.getTotalLength();
  if (
    x < path.getPointAtLength(0).x - 0.5 ||
    x > path.getPointAtLength(to).x + 0.5
  )
    return null;
  for (let i = 0; i < 12; i++) {
    const middle = (from + to) / 2;
    if (path.getPointAtLength(middle).x < x) from = middle;
    else to = middle;
  }
  return path.getPointAtLength(to);
}

/**
 * The pointer's line over a chart, with a dot riding each of the chart's lines.
 *
 * The library's own cursor jumps from day to day, which reads as lag however fast it is.
 * This one is where the pointer is: the event moves it directly, with no render and no
 * animation. The library still picks the day, and its cursor still shows for the keyboard.
 */
export function Glide({
  height,
  lines,
  children,
}: {
  height: number;
  /** The most lines the chart draws. */
  lines: number;
  children: ReactNode;
}) {
  const rule = useRef<SVGLineElement>(null);
  const dots = useRef<(SVGCircleElement | null)[]>([]);

  function follow(event: PointerEvent<HTMLDivElement>) {
    const chart = event.currentTarget.querySelector("svg.ts-chart");
    if (!chart) return;
    const box = chart.getBoundingClientRect();
    const paths = chart.querySelectorAll<SVGPathElement>(
      ".ts-chart__line path",
    );
    // As far as the lines go: there can be room for a bar after them.
    const end = Math.max(
      ...[...paths].map((p) => p.getPointAtLength(p.getTotalLength()).x),
    );
    const x = Math.min(
      Math.max(event.clientX - box.left, MARGIN.left),
      Math.min(end, box.width - MARGIN.right),
    );
    rule.current?.setAttribute("transform", `translate(${x} 0)`);
    dots.current.forEach((dot, i) => {
      const at = paths[i] ? pointAt(paths[i], x) : null;
      dot?.setAttribute("visibility", at ? "visible" : "hidden");
      if (!at) return;
      dot?.setAttribute("transform", `translate(${x} ${at.y})`);
      dot?.setAttribute("fill", paths[i].getAttribute("stroke")!);
    });
    event.currentTarget.dataset.gliding = "";
  }

  function stop(event: PointerEvent<HTMLDivElement>) {
    delete event.currentTarget.dataset.gliding;
  }

  return (
    <div
      className="chart-glide relative"
      onPointerMove={follow}
      onPointerLeave={stop}
      onPointerCancel={stop}
    >
      {children}
      <svg
        aria-hidden="true"
        className="chart-glide-cursor pointer-events-none absolute inset-0 size-full overflow-visible"
      >
        <line
          ref={rule}
          y1={MARGIN.top}
          y2={height - MARGIN.bottom}
          stroke="var(--foreground)"
          strokeOpacity={0.25}
          strokeDasharray="4 4"
        />
        {Array.from({ length: lines }, (_, i) => (
          <circle
            key={i}
            ref={(node) => {
              dots.current[i] = node;
            }}
            r={5}
            stroke="var(--card)"
            strokeWidth={3}
          />
        ))}
      </svg>
    </div>
  );
}

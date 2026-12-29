import type { SkillAudits } from "@/lib/catalog-types";
import { AuditIcon } from "@/components/audit-status";
import { useLiveInsights } from "@/hooks/use-live-insights";

/**
 * A skill page's sections as small pictures, for the list beside it
 * (skill-sections.tsx). Each is drawn from the section's own data. Its parts move once
 * when the section becomes the one being read (`.mini-*` in globals.css).
 */

const W = 64;
const H = 20;

/** The install curve itself, with the newest day at the end of it. */
export function InstallsMini({
  source,
  skillId,
}: {
  source: string;
  skillId: string;
}) {
  const { data } = useLiveInsights(source, skillId);
  const days = data?.snapshots ?? [];
  if (days.length < 2) return <span className="block h-5 w-16" />;
  const counts = days.map((d) => d.installs);
  const low = Math.min(...counts);
  const span = Math.max(...counts) - low || 1;
  const at = counts.map((n, i) => [
    2 + (i / (counts.length - 1)) * (W - 8),
    H - 4 - ((n - low) / span) * (H - 8),
  ]);
  const [x, y] = at.at(-1)!;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block">
      <polyline
        points={at
          .map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`)
          .join(" ")}
        pathLength={1}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="mini-draw"
      />
      <circle
        cx={x}
        cy={y}
        r="3"
        strokeWidth="1.75"
        className="mini-rise fill-yolk stroke-foreground [--i:6]"
      />
    </svg>
  );
}

/** One verdict per auditor. */
export function SecurityMini({ audits }: { audits: SkillAudits | null }) {
  const statuses = audits?.length ? audits.map((a) => a.status) : ["unknown"];
  return (
    <span className="flex justify-end gap-1">
      {statuses.slice(0, 5).map((status, i) => (
        <span key={i} className="mini-rise" style={{ "--i": i } as never}>
          <AuditIcon status={status} className="size-4" />
        </span>
      ))}
    </span>
  );
}

/** A dot per version on a line, up to five, the current one in yellow. */
export function ChangesMini({ count }: { count: number }) {
  const dots = Math.min(Math.max(count, 1), 5);
  const gap = 11;
  const start = W - 6 - (dots - 1) * gap;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block">
      {dots > 1 && (
        <path
          d={`M${start} 10H${W - 6}`}
          pathLength={1}
          stroke="currentColor"
          strokeWidth="1.75"
          className="mini-draw"
        />
      )}
      {Array.from({ length: dots }, (_, i) => (
        <circle
          key={i}
          cx={start + i * gap}
          cy="10"
          r={i === dots - 1 ? 3.5 : 2.5}
          style={{ "--i": i } as never}
          className={
            i === dots - 1
              ? "mini-rise fill-yolk stroke-foreground stroke-[1.75]"
              : "mini-rise fill-current"
          }
        />
      ))}
    </svg>
  );
}

/** Lines of text under a heading. */
export function FileMini() {
  return (
    <svg width="30" height={H} viewBox={`0 0 30 ${H}`} className="block">
      {[14, 28, 24, 18].map((width, i) => (
        <rect
          key={i}
          x="1"
          y={1.5 + i * 4.75}
          width={width}
          height={i === 0 ? 3 : 2}
          rx="1"
          fill="currentColor"
          style={{ "--i": i } as never}
          className="mini-type"
        />
      ))}
    </svg>
  );
}

/** A short list, each with its button. */
export function SimilarMini() {
  return (
    <svg width="34" height={H} viewBox={`0 0 34 ${H}`} className="block">
      {[20, 15, 18].map((width, i) => (
        <g key={i} style={{ "--i": i } as never} className="mini-type">
          <rect
            x="1"
            y={2.25 + i * 6.5}
            width={width}
            height="2.5"
            rx="1.25"
            fill="currentColor"
          />
          <circle cx="30.5" cy={3.5 + i * 6.5} r="2.25" fill="currentColor" />
        </g>
      ))}
    </svg>
  );
}

/** The same sheet more than once, this one in front. */
export function CopiesMini({ count }: { count: number }) {
  const behind = Math.min(Math.max(count, 1), 3);
  return (
    <svg width="34" height={H} viewBox={`0 0 34 ${H}`} className="block">
      {Array.from({ length: behind + 1 }, (_, i) => (
        <rect
          key={i}
          x={33 - 13 - (behind - i) * 6}
          y="2"
          width="12"
          height="16"
          rx="3.5"
          strokeWidth="1.75"
          style={{ "--i": i } as never}
          className={
            i === behind
              ? "mini-rise fill-yolk stroke-foreground"
              : "mini-rise fill-card stroke-current"
          }
        />
      ))}
    </svg>
  );
}

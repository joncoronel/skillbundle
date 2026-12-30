import { cn } from "@/lib/utils";

/** The left edge of each. */
const EYES = [13.75, 27.75];

const ALONE = "M2 25a23 23 0 0 1 46 0v5a6 6 0 0 1-6 6H8a6 6 0 0 1-6-6z";
/** Square at the bottom, so nothing shows between it and the edge. */
const BEHIND_AN_EDGE = "M2 36V25a23 23 0 0 1 46 0v11z";

/**
 * Peep, the logo: two eyes over an edge. On its own its bottom corners are rounded.
 * `isBehindEdge` squares them, for when it looks over something (the search box, a panel).
 *
 * `look` is where the eyes point, from -1 to 1 each way. `happy` closes them for a
 * moment, for when something worked.
 */
export function Peep({
  className,
  look = [0.5, -0.3],
  happy = false,
  isReading = false,
  isBehindEdge = false,
}: {
  className?: string;
  look?: readonly [x: number, y: number];
  happy?: boolean;
  /** Eyes going along lines of text, while something is being worked out. */
  isReading?: boolean;
  isBehindEdge?: boolean;
}) {
  const [x, y] = look;
  return (
    <svg
      viewBox="0 0 50 36"
      aria-hidden="true"
      className={cn("block h-6 w-auto shrink-0", className)}
    >
      <path d={isBehindEdge ? BEHIND_AN_EDGE : ALONE} className="fill-yolk" />
      <g
        className={cn(
          "transition-transform duration-300 ease-out-cubic motion-reduce:transition-none",
          isReading && "peep-reading",
        )}
        style={{ transform: `translate(${x * 4}px, ${y * 2.5}px)` }}
      >
        <g
          className={cn(
            "transition-opacity duration-100",
            happy && "opacity-0",
          )}
        >
          <g className="peep-open">
            {EYES.map((left) => (
              <g key={left}>
                <rect
                  x={left}
                  y="13"
                  width="8.5"
                  height="14"
                  rx="4.25"
                  className="fill-yolk-foreground"
                />
                <circle
                  cx={left + 4.25 + x * 1.6}
                  cy={17.5 + y * 1.6}
                  r="1.9"
                  fill="#fff"
                />
              </g>
            ))}
          </g>
          {/* A blink is these drawings in turn (globals.css). Squashing the eyes left
              them blurry afterwards: the browser kept the picture it made of them
              squashed, and stretched it. */}
          {(
            [
              ["peep-half", 6],
              ["peep-shut", 2],
            ] as const
          ).map(([name, height]) => (
            <g
              key={name}
              className={cn(name, "fill-yolk-foreground opacity-0")}
            >
              {EYES.map((left) => (
                <rect
                  key={left}
                  x={left}
                  y={20.5 - height / 2}
                  width="8.5"
                  height={height}
                  rx={height / 2}
                />
              ))}
            </g>
          ))}
        </g>
        <g
          fill="none"
          strokeWidth="3.2"
          strokeLinecap="round"
          className={cn(
            "stroke-yolk-foreground transition-opacity duration-100",
            !happy && "opacity-0",
          )}
        >
          <path d="M13.8 21.5q4.2-6 8.4 0" />
          <path d="M27.8 21.5q4.2-6 8.4 0" />
        </g>
      </g>
    </svg>
  );
}

export const BRAND = "Skillpeep";

/** The wordmark. Lowercase on the page, with the capital in the accessible text. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("text-[1.3125rem] leading-none font-bold", className)}>
      <span aria-hidden="true">skillpeep</span>
      <span className="sr-only">{BRAND}</span>
    </span>
  );
}

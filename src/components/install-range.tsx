import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useExplorerState, useFacetScope } from "@/components/explorer-state";
import { Button } from "@/components/ui/cubby-ui/button";
import { Slider } from "@/components/ui/cubby-ui/slider";
import {
  fromStops,
  INSTALL_STEPS,
  installRangeLabel,
  NO_LIMIT,
  shortCount,
  toStops,
  type InstallRange as Range,
} from "@/lib/install-steps";
import { countByInstalls } from "@/lib/search/typesense";
import { cn } from "@/lib/utils";

/** The steps with a number under them. */
const LABELLED = [0, 100, 1_000, 10_000, 100_000, 1_000_000];

/**
 * From how many installs to how many. The bars show where the search's skills are, so you
 * can see what a range would leave before letting go. Letting go is what searches.
 */
export function InstallRange() {
  const { minInstalls, maxInstalls, setParams } = useExplorerState();
  const [range, setRange] = useState<Range>(() =>
    toStops(minInstalls, maxInstalls),
  );
  // Changed from somewhere else: the filter's ×, or "Clear all".
  const current = `${minInstalls}-${maxInstalls}`;
  const [seen, setSeen] = useState(current);
  if (current !== seen) {
    setSeen(current);
    setRange(toStops(minInstalls, maxInstalls));
  }

  const scope = useFacetScope("installs");
  const { data: counts } = useQuery({
    queryKey: ["typesense-install-counts", scope],
    queryFn: ({ signal }) => countByInstalls(INSTALL_STEPS, { scope, signal }),
    staleTime: 5 * 60_000,
  });
  const [from, to] = range;
  const inRange = counts?.slice(from, to).reduce((sum, n) => sum + n, 0);
  const most = Math.max(1, ...(counts ?? []));
  const stops = fromStops(range);
  // An address can have a range that isn't on the stops. Until it's moved, that is the
  // one in use, and the bars can't say how many are in part of one.
  const kept = toStops(minInstalls, maxInstalls);
  const exact = fromStops(kept);
  const isBetweenStops =
    range[0] === kept[0] &&
    range[1] === kept[1] &&
    (exact.minInstalls !== minInstalls || exact.maxInstalls !== maxInstalls);
  const min = isBetweenStops ? minInstalls : stops.minInstalls;
  const max = isBetweenStops ? maxInstalls : stops.maxInstalls;
  const isNarrowed = min !== null || max !== null;

  return (
    <div className="px-3 pt-1.5 in-data-[slot=drawer-body]:px-0">
      <div className="flex min-h-11 items-start justify-between gap-3">
        <p className="text-sm">
          <span className="block font-medium">
            {installRangeLabel(min, max)}
          </span>
          <span className="block text-muted-foreground tabular-nums">
            {inRange === undefined || isBetweenStops
              ? "\u00a0"
              : `${inRange.toLocaleString("en-US")} ${inRange === 1 ? "skill" : "skills"}`}
          </span>
        </p>
        {isNarrowed && (
          <Button
            variant="ghost"
            size="sm"
            className="-mr-2.5"
            onClick={() => setParams({ minInstalls: null, maxInstalls: null })}
          >
            Any
          </Button>
        )}
      </div>
      {/* In by half a knob, so one at either end stays inside. */}
      <div className="px-2.5">
        <div aria-hidden="true" className="mt-2 flex h-16 items-end">
          {INSTALL_STEPS.map((step, i) => (
            <span key={step} className="flex h-full flex-1 items-end px-px">
              <span
                className={cn(
                  "w-full rounded-t-[3px] transition-[height] duration-300 ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none",
                  i >= from && i < to ? "bg-primary" : "bg-foreground/15",
                )}
                style={{
                  // By the square root, or the few very popular skills wouldn't show.
                  height: counts?.[i]
                    ? `max(3px, ${Math.sqrt(counts[i] / most) * 100}%)`
                    : 0,
                }}
              />
            </span>
          ))}
        </div>
        <Slider
          value={range as [number, number]}
          min={0}
          max={NO_LIMIT}
          step={1}
          minStepsBetweenValues={1}
          color="primary"
          aria-label="Installs"
          getAriaLabel={(i) => (i === 0 ? "At least" : "Fewer than")}
          getAriaValueText={(_, stop) =>
            stop === NO_LIMIT
              ? "No limit"
              : `${INSTALL_STEPS[stop].toLocaleString("en-US")} installs`
          }
          onValueChange={(next) => setRange(next as [number, number])}
          onValueCommitted={(next) =>
            setParams(fromStops(next as [number, number]))
          }
          // Up against the bars, which stand on it.
          className="-mt-2 **:data-[slot=slider-thumb]:border-3 **:data-[slot=slider-thumb]:border-primary **:data-[slot=slider-thumb]:bg-surface-3 **:data-[slot=slider-track]:h-1"
        />
        <div
          aria-hidden="true"
          className="relative mt-1 h-5 text-xs text-muted-foreground tabular-nums"
        >
          {LABELLED.map((n) => (
            <span
              key={n}
              className="absolute -translate-x-1/2"
              style={{
                left: `${(INSTALL_STEPS.indexOf(n as (typeof INSTALL_STEPS)[number]) / NO_LIMIT) * 100}%`,
              }}
            >
              {shortCount(n)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

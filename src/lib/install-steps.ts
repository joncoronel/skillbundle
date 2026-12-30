import { formatInstalls } from "@/lib/utils";

/**
 * Where the installs slider can stop. They grow as they go (1, 2, 5, 10, 20, 50), because
 * installs run from a handful to millions and most skills have under a thousand:
 * on an even scale they would share the first pixel.
 */
export const INSTALL_STEPS = [
  0, 10, 20, 50, 100, 200, 500, 1_000, 2_000, 5_000, 10_000, 20_000, 50_000,
  100_000, 200_000, 500_000, 1_000_000,
] as const;

/** One past the last step: no upper end. */
export const NO_LIMIT = INSTALL_STEPS.length;

/** From one stop to another. The last is NO_LIMIT. */
export type InstallRange = readonly [from: number, to: number];

/** A range in installs as stops on the slider. An address can have any number, so the
 *  range is widened to the stops around it. */
export function toStops(min: number | null, max: number | null): InstallRange {
  const from = INSTALL_STEPS.findLastIndex((n) => n <= (min ?? 0));
  const to = max === null ? -1 : INSTALL_STEPS.findIndex((n) => n >= max);
  const start = Math.max(0, from);
  return [start, to === -1 ? NO_LIMIT : Math.max(to, start + 1)];
}

/** And back, with nothing for an end that leaves nothing out. */
export const fromStops = ([from, to]: InstallRange) => ({
  minInstalls: from === 0 ? null : INSTALL_STEPS[from],
  maxInstalls: to === NO_LIMIT ? null : INSTALL_STEPS[to],
});

/** "1k", "250": as short as it can be said. */
export const shortCount = (n: number) => formatInstalls(n).replace(".0", "");

export function installRangeLabel(
  min: number | null,
  max: number | null,
): string {
  if (max === null)
    return min ? `${shortCount(min)}+ installs` : "Any number of installs";
  if (!min) return `Under ${shortCount(max)} installs`;
  return `${shortCount(min)} to ${shortCount(max)} installs`;
}

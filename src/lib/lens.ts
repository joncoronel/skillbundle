/** The arithmetic of the lens beside a skill's page (src/components/skill-sections.tsx).
 *  `tops` are the sections' places on the page, then the end of the last one. */

/** A row's height. */
export const ROW = 36;
/** What the header covers of the screen. */
const HEADER = 80;

/** How much of a section has to be on screen, or how much of the screen it has to fill,
 *  for the lens to take it in. Less to keep it than to take it, or the lens would flicker
 *  for someone reading right at the edge. */
const TAKE = 0.6;
const KEEP = 0.45;

export type Rows = { first: number; last: number };

/** The rows the lens holds: always whole ones, and at least the one most on screen.
 *  Null when none of them is on screen. */
export function rowsAt(
  y: number,
  screen: number,
  tops: number[],
  held: Rows | null,
): Rows | null {
  const from = y + HEADER;
  const to = y + screen;
  const shares = tops.slice(0, -1).map((top, i) => {
    const seen = Math.min(tops[i + 1], to) - Math.max(top, from);
    return Math.max(0, seen / (tops[i + 1] - top), seen / (to - from));
  });
  const most = Math.max(...shares);
  if (most === 0) return null;
  const isIn = shares.map(
    (share, i) =>
      share === most ||
      share >= (held && i >= held.first && i <= held.last ? KEEP : TAKE),
  );
  return { first: isIn.indexOf(true), last: isIn.lastIndexOf(true) };
}

/** Where on the list the middle of the screen is, in pixels. Each section's stretch of
 *  the page maps to its row, so a long section goes by slowly and a short one fast. */
export function placeOf(y: number, screen: number, tops: number[]): number {
  const middle = y + (HEADER + screen) / 2;
  const i = tops.findLastIndex((top) => top <= middle);
  if (i < 0) return 0;
  if (i >= tops.length - 1) return (tops.length - 1) * ROW;
  return (i + (middle - tops[i]) / (tops[i + 1] - tops[i])) * ROW;
}

/** The scroll position for a place on the list: `placeOf` the other way round. */
export function scrollFor(place: number, screen: number, tops: number[]) {
  const at = Math.min(Math.max(place / ROW, 0), tops.length - 1);
  const i = Math.min(Math.floor(at), tops.length - 2);
  const middle = tops[i] + (at - i) * (tops[i + 1] - tops[i]);
  return middle - (HEADER + screen) / 2;
}

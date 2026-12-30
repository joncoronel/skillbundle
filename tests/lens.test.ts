import { describe, expect, it } from "vitest";
import { placeOf, ROW, rowsAt, scrollFor, type Rows } from "../src/lib/lens";

// Three sections, the middle one long, on an 800px screen.
const TOPS = [500, 1100, 6100, 6500];
const at = (y: number, held: Rows | null = null) => rowsAt(y, 800, TOPS, held);

describe("the lens beside a skill's page", () => {
  it("holds one section when that is what's on screen", () => {
    expect(at(450)).toEqual({ first: 0, last: 0 });
    expect(at(3000)).toEqual({ first: 1, last: 1 });
  });

  it("holds several when several are", () => {
    expect(rowsAt(0, 800, [100, 300, 500, 700], null)).toEqual({
      first: 0,
      last: 2,
    });
  });

  it("is out of sight when no section is on screen", () => {
    expect(rowsAt(0, 400, TOPS, null)).toBeNull();
  });

  it("only ever goes down as the page does", () => {
    let held: Rows | null = null;
    for (let y = 0; y <= 6000; y += 10) {
      const next = at(y, held);
      if (held && next) {
        expect(next.first).toBeGreaterThanOrEqual(held.first);
        expect(next.last).toBeGreaterThanOrEqual(held.last);
      }
      held = next;
    }
    expect(held?.last).toBe(2);
  });

  it("doesn't flicker for someone at the edge", () => {
    for (let y = 0; y <= 6000; y += 10) {
      // Once it has settled, going back and forth changes nothing.
      const settled = at(y - 5, at(y + 5, at(y - 5)));
      expect(at(y + 5, settled)).toEqual(settled);
    }
  });

  it("can be dragged anywhere", () => {
    for (const place of [0.3 * ROW, 1.4 * ROW, 2.8 * ROW])
      expect(placeOf(scrollFor(place, 800, TOPS), 800, TOPS)).toBeCloseTo(
        place,
      );
  });
});

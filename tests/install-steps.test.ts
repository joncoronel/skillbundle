import { expect, test } from "vitest";
import {
  fromStops,
  INSTALL_STEPS,
  installRangeLabel,
  NO_LIMIT,
  toStops,
} from "../src/lib/install-steps";

test("every range on the slider survives the address", () => {
  for (let from = 0; from < NO_LIMIT; from++)
    for (let to = from + 1; to <= NO_LIMIT; to++) {
      const { minInstalls, maxInstalls } = fromStops([from, to]);
      expect(toStops(minInstalls, maxInstalls)).toEqual([from, to]);
    }
});

test("a range between the stops is widened to them", () => {
  const [from, to] = toStops(300, 7_000);
  expect([INSTALL_STEPS[from], INSTALL_STEPS[to]]).toEqual([200, 10_000]);
});

test("nonsense in the address still leaves a range", () => {
  for (const [min, max] of [
    [-5, null],
    [9_000_000, null],
    [5_000, 100],
    [null, 0],
    [null, 99_000_000],
  ] as const) {
    const [from, to] = toStops(min, max);
    expect(from).toBeGreaterThanOrEqual(0);
    expect(to).toBeGreaterThan(from);
    expect(to).toBeLessThanOrEqual(NO_LIMIT);
  }
});

test("a range in words", () => {
  expect(installRangeLabel(null, null)).toBe("Any number of installs");
  expect(installRangeLabel(1_000, null)).toBe("1k+ installs");
  expect(installRangeLabel(null, 10_000)).toBe("Under 10k installs");
  expect(installRangeLabel(1_000, 10_000)).toBe("1k to 10k installs");
  expect(installRangeLabel(1_500, null)).toBe("1.5k+ installs");
});

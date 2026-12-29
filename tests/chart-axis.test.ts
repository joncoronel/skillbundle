import { expect, test } from "vitest";
import { axisCounts } from "../src/components/charts/kit";

const labels = (ticks: number[]) => ticks.map(axisCounts(ticks));

test("a tick's label says where it is, not the nearest round number", () => {
  expect(labels([1_400_000, 1_600_000])).toEqual(["1.4M", "1.6M"]);
  expect(labels([1_750_000, 1_760_000])).toEqual(["1.75M", "1.76M"]);
  expect(labels([1_000_000, 2_000_000])).toEqual(["1M", "2M"]);
  expect(labels([800_000, 1_000_000, 1_200_000])).toEqual([
    "800K",
    "1M",
    "1.2M",
  ]);
  expect(labels([0, 50, 100])).toEqual(["0", "50", "100"]);
  expect(labels([1_773_000, 1_774_000])).toEqual(["1.773M", "1.774M"]);
});

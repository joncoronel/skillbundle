import { describe, expect, test } from "vitest";
import {
  isRefinement,
  searchResultCache,
} from "../src/hooks/use-debounced-query-value";

describe("isRefinement", () => {
  test("typing on, going back a letter and the same text", () => {
    expect(isRefinement("rea", "react")).toBe(true);
    expect(isRefinement("react", "rea")).toBe(true);
    expect(isRefinement("React", "react")).toBe(true);
    expect(isRefinement("", "")).toBe(true);
  });
  test("a different search, or one begun from nothing", () => {
    expect(isRefinement("pdf", "react")).toBe(false);
    expect(isRefinement("redis", "react")).toBe(false);
    expect(isRefinement("r", "")).toBe(false);
    expect(isRefinement("", "react")).toBe(false);
  });
});

test("old rows are only held for a refinement", () => {
  const rows = ["a"];
  const held = (query: string, before: string) =>
    searchResultCache(query).placeholderData(rows, {
      queryKey: ["search", before],
    });
  expect(held("react", "rea")).toBe(rows);
  expect(held("pdf", "rea")).toBeUndefined();
  expect(held("r", "")).toBeUndefined();
});

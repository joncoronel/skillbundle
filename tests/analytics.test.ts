import { afterEach, expect, it, vi } from "vitest";
import { track } from "@/lib/analytics";

afterEach(() => vi.unstubAllGlobals());

it("sends an event to the analytics script", () => {
  const stats = { track: vi.fn() };
  vi.stubGlobal("window", { stats });
  track("repo_match_run", { demo: true });
  expect(stats.track).toHaveBeenCalledWith("repo_match_run", { demo: true });
});

it("waits for a script that is still loading, and sends once", () => {
  const page: { stats?: { track: ReturnType<typeof vi.fn> } } = {};
  const script = new EventTarget();
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", { querySelector: () => script });
  track("error_boundary_shown", { boundary: "root" });
  page.stats = { track: vi.fn() };
  script.dispatchEvent(new Event("load"));
  script.dispatchEvent(new Event("load"));
  expect(page.stats.track).toHaveBeenCalledTimes(1);
});

it("does nothing on a page without the script", () => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("document", { querySelector: () => null });
  expect(() => track("repo_match_run")).not.toThrow();
});

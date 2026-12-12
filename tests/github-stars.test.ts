/**
 * The skill page's GitHub star count (src/server/github-stars.ts) is cached
 * per repo, so skills sharing a repo, and every tab of each, ask GitHub once.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { loadStars } from "../src/server/github-stars";

let store: Map<string, { body: string; maxAge: number }>;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  store = new Map();
  vi.stubGlobal("caches", {
    default: {
      match: async (req: Request) => {
        const hit = store.get(req.url);
        return hit ? new Response(hit.body) : undefined;
      },
      put: async (req: Request, res: Response) => {
        const maxAge = Number(
          res.headers.get("Cache-Control")?.match(/max-age=(\d+)/)?.[1],
        );
        store.set(req.url, { body: await res.text(), maxAge });
      },
    },
  });
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

test("asks GitHub once per repo, then answers from the cache for a day", async () => {
  fetchMock.mockResolvedValue(Response.json({ stargazers_count: 42 }));
  expect(await loadStars("owner/repo")).toBe(42);
  expect(await loadStars("owner/repo")).toBe(42);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect([...store.values()][0].maxAge).toBe(86400);
});

test("remembers a failure for 15 minutes rather than retrying every render", async () => {
  fetchMock.mockResolvedValue(new Response("rate limited", { status: 403 }));
  expect(await loadStars("owner/repo")).toBe("failed");
  expect(await loadStars("owner/repo")).toBe("failed");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect([...store.values()][0].maxAge).toBe(900);
});

test("a well-known source has no repo and never asks GitHub", async () => {
  expect(await loadStars("example.com")).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

test("without the Cache API it still answers, asking GitHub each time", async () => {
  vi.stubGlobal("caches", undefined);
  fetchMock.mockImplementation(async () =>
    Response.json({ stargazers_count: 7 }),
  );
  expect(await loadStars("owner/repo")).toBe(7);
  expect(await loadStars("owner/repo")).toBe(7);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("a repo GitHub says is gone has no stars, cached for a day", async () => {
  fetchMock.mockResolvedValue(new Response("not found", { status: 404 }));
  expect(await loadStars("owner/gone")).toBeNull();
  expect(await loadStars("owner/gone")).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect([...store.values()][0].maxAge).toBe(86400);
});

test("an unreadable cache entry is a miss, not an error", async () => {
  store.set("https://skillbundle.dev/__stars/owner/repo", {
    body: "not json",
    maxAge: 86400,
  });
  fetchMock.mockResolvedValue(Response.json({ stargazers_count: 3 }));
  expect(await loadStars("owner/repo")).toBe(3);
});

test("dot segments never reach GitHub", async () => {
  expect(await loadStars("owner/..")).toBeNull();
  expect(await loadStars("../repo")).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

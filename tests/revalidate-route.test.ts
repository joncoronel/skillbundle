// @vitest-environment node
//
// The rest of the suite runs in edge-runtime (see vitest.config.ts) because
// convex-test needs it. This route uses `node:crypto`'s timingSafeEqual (via
// src/lib/shared-secret.ts), which edge-runtime does not provide, so this file
// opts into node.

import { beforeEach, describe, expect, it, vi } from "vitest";

const { purgeMock } = vi.hoisted(() => ({
  purgeMock: vi.fn(async () => ({ success: true, errors: [] as unknown[] })),
}));

// Workers Cache, which only exists inside workerd. The route's job is to
// decide what to purge; whether Cloudflare evicts it is platform behaviour,
// checked by hand against the deployed Worker (docs/tanstack-start-migration.md).
vi.mock("cloudflare:workers", () => ({ cache: { purge: purgeMock } }));

import { Route } from "../src/routes/api/revalidate";
import { SITE_TAGS, skillPageTag } from "../src/lib/cache-tags";

type Handler = (ctx: { request: Request }) => Promise<Response>;
const POST = (request: Request) =>
  (Route.options.server!.handlers as { POST: Handler }).POST({ request });

const SECRET = "test-secret-value";

function post(body: unknown, secret?: string, rawBody?: string) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (secret !== undefined) headers["x-revalidate-secret"] = secret;
  return new Request("http://localhost/api/revalidate", {
    method: "POST",
    headers,
    body: rawBody ?? JSON.stringify(body),
  });
}

beforeEach(() => {
  purgeMock.mockClear();
  purgeMock.mockImplementation(async () => ({ success: true, errors: [] }));
  process.env.REVALIDATE_SECRET = SECRET;
});

/**
 * Covers what is decidable without a deployment: the shared-secret gate, the
 * tag allowlist, and how tags are batched into purges.
 *
 * This route is the only unauthenticated write surface in the app, so the
 * gate is the whole security story.
 */
describe("POST /api/revalidate", () => {
  describe("rejects", () => {
    it("a request with no secret header", async () => {
      const res = await POST(post({ tag: "skill-sync" }));
      expect(res.status).toBe(401);
      expect(purgeMock).not.toHaveBeenCalled();
    });

    it("a wrong secret of the same length", async () => {
      // Same length on purpose: the comparison is constant-time and the
      // length check must not be the only thing rejecting it.
      const wrong = "x".repeat(SECRET.length);
      expect(wrong).toHaveLength(SECRET.length);
      const res = await POST(post({ tag: "skill-sync" }, wrong));
      expect(res.status).toBe(401);
      expect(purgeMock).not.toHaveBeenCalled();
    });

    it("a secret that is a prefix of the real one", async () => {
      // timingSafeEqual throws on unequal lengths; the route must fail closed
      // rather than surface a 500.
      const res = await POST(post({ tag: "skill-sync" }, SECRET.slice(0, 4)));
      expect(res.status).toBe(401);
      expect(purgeMock).not.toHaveBeenCalled();
    });

    it("every request when the server has no secret configured", async () => {
      delete process.env.REVALIDATE_SECRET;
      const res = await POST(post({ tag: "skill-sync" }, SECRET));
      expect(res.status).toBe(401);
      expect(purgeMock).not.toHaveBeenCalled();
    });

    it("a body that is not JSON", async () => {
      const res = await POST(post(null, SECRET, "not json"));
      expect(res.status).toBe(400);
      expect(purgeMock).not.toHaveBeenCalled();
    });

    it("a tag outside the allowlist", async () => {
      const res = await POST(post({ tag: "arbitrary-tag" }, SECRET));
      expect(res.status).toBe(400);
      expect(purgeMock).not.toHaveBeenCalled();
    });

    it("a non-string tag", async () => {
      const res = await POST(post({ tag: 42 }, SECRET));
      expect(res.status).toBe(400);
      expect(purgeMock).not.toHaveBeenCalled();
    });
  });

  describe("accepts", () => {
    // Spelled out rather than imported from src/lib/cache-tags.ts on purpose: the
    // route derives its allowlist from that module, so importing it here would
    // make this test tautological. This literal is the independent statement of
    // what the route must accept. `convex/lib/revalidate.ts` takes its `SiteTag`
    // union from the same module, so the Convex side is checked by the compiler
    // and this covers the runtime half.
    //
    // Worth keeping honest because the failure is silent: a tag Convex pings
    // that the route rejects returns 400, which revalidateSiteTag logs and
    // swallows, and the page quietly waits for its cache lifetime instead.
    const ALLOWED = ["home-popular", "skill-sync"];

    it("accepts exactly these tags and no others", () => {
      expect([...SITE_TAGS].sort()).toEqual([...ALLOWED].sort());
    });

    for (const tag of ALLOWED) {
      it(`purges "${tag}"`, async () => {
        const res = await POST(post({ tag }, SECRET));
        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({
          revalidated: true,
          count: 1,
        });
        expect(purgeMock).toHaveBeenCalledExactlyOnceWith({ tags: [tag] });
      });
    }

    it("purges everything on { all: true }", async () => {
      const res = await POST(post({ all: true }, SECRET));
      expect(res.status).toBe(200);
      await expect(res.json()).resolves.toEqual({
        revalidated: true,
        all: true,
      });
      expect(purgeMock).toHaveBeenCalledExactlyOnceWith({
        purgeEverything: true,
      });
    });
  });

  describe("skill page batches", () => {
    const a = skillPageTag("owner/repo", "a");
    const b = skillPageTag("owner/repo", "b");

    it("purges every tag in a valid batch", async () => {
      const res = await POST(post({ tags: [a, b] }, SECRET));
      expect(res.status).toBe(200);
      await expect(res.json()).resolves.toEqual({
        revalidated: true,
        count: 2,
      });
      expect(purgeMock).toHaveBeenCalledExactlyOnceWith({ tags: [a, b] });
    });

    it("splits a batch into purges of at most 100 tags", async () => {
      // Workers Cache takes at most 100 tags per purge call.
      const tags = Array.from({ length: 250 }, (_, i) =>
        skillPageTag("owner/repo", `s${i}`),
      );
      const res = await POST(post({ tags }, SECRET));
      expect(res.status).toBe(200);
      const sizes = purgeMock.mock.calls.map(
        (call) => (call as unknown as [{ tags: string[] }])[0].tags.length,
      );
      expect(sizes).toEqual([100, 100, 50]);
    });

    it("answers 503 when a purge fails, so Convex keeps the batch queued", async () => {
      purgeMock.mockImplementation(async () => ({
        success: false,
        errors: ["rate limited"],
      }));
      const res = await POST(post({ tags: [a] }, SECRET));
      expect(res.status).toBe(503);
    });

    it("needs the secret like everything else", async () => {
      const res = await POST(post({ tags: [a] }));
      expect(res.status).toBe(401);
      expect(purgeMock).not.toHaveBeenCalled();
    });

    it("rejects the whole batch if one tag is not a skill page tag", async () => {
      // All or nothing, so the Convex queue keeps the batch and retries it.
      for (const bad of ["skill-sync", "home-popular", "skill:", "", 42]) {
        const res = await POST(post({ tags: [a, bad] }, SECRET));
        expect(res.status, String(bad)).toBe(400);
      }
      expect(purgeMock).not.toHaveBeenCalled();
    });

    it("rejects an empty or oversized batch", async () => {
      expect((await POST(post({ tags: [] }, SECRET))).status).toBe(400);
      const big = Array.from({ length: 501 }, (_, i) =>
        skillPageTag("owner/repo", `s${i}`),
      );
      expect((await POST(post({ tags: big }, SECRET))).status).toBe(400);
      expect(purgeMock).not.toHaveBeenCalled();
    });
  });
});

/** Which credential each request to skills.sh carries. */
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { listSkills } from "../../convex/lib/skillsApi";

const RELAY = "https://relay.test/api/skills-token";
const MINUTE = 60_000;

let skillsAuth: typeof import("../src/skills-auth").skillsAuth;
beforeEach(async () => {
  // It remembers the token between calls, so each test gets a new copy.
  vi.resetModules();
  ({ skillsAuth } = await import("../src/skills-auth"));
  vi.stubEnv("SKILLS_TOKEN_URL", RELAY);
  vi.stubEnv("SKILLS_TOKEN_SECRET", "test-relay-secret");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The relay hands out t1, t2 and so on, each good for two hours. */
function web({ relayDown = false, refuseTokens = false } = {}) {
  let relayCalls = 0;
  const sent: (string | null)[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const headers = new Headers(init.headers);
      if (url === RELAY) {
        relayCalls++;
        expect(headers.get("x-skills-token-secret")).toBe("test-relay-secret");
        if (relayDown) return new Response("down", { status: 503 });
        return Response.json({
          token: `t${relayCalls}`,
          expiresAt: Date.now() + 120 * MINUTE,
        });
      }
      const credential = headers.get("Authorization");
      // One after the other, so a refusal arrives while others are on their way.
      await scheduler.wait(sent.push(credential) * 5);
      return refuseTokens && credential !== "Bearer test-key"
        ? new Response("no", { status: 401 })
        : Response.json({ data: [], pagination: { hasMore: false } });
    }),
  );
  return { sent, relayCalls: () => relayCalls };
}
/** What one step does: signs in once, then asks. */
const step = async () => {
  const auth = await skillsAuth(env);
  await listSkills(auth, { view: "hot", page: 0, perPage: 1 });
  await listSkills(auth, { view: "hot", page: 0, perPage: 1 });
};

test("one token is used until shortly before it runs out", async () => {
  const { sent, relayCalls } = web();
  await step();
  vi.setSystemTime(Date.now() + 100 * MINUTE);
  await step();
  expect(relayCalls()).toBe(1);
  vi.setSystemTime(Date.now() + 10 * MINUTE);
  await step();
  expect(sent).toEqual([
    ...Array(4).fill("Bearer t1"),
    ...Array(2).fill("Bearer t2"),
  ]);
});

test("the key is used while the relay is down, and the relay isn't asked every step", async () => {
  const { sent, relayCalls } = web({ relayDown: true });
  await step();
  await step();
  expect(sent).toEqual(Array(4).fill("Bearer test-key"));
  expect(relayCalls()).toBe(1);
  web();
  vi.setSystemTime(Date.now() + 11 * MINUTE);
  expect(await skillsAuth(env)).toMatchObject({ oidcToken: "t1" });
});

test("requests already on their way when the token is refused go again with the key", async () => {
  const { sent } = web({ refuseTokens: true });
  const auth = await skillsAuth(env);
  const ask = () => listSkills(auth, { view: "hot", page: 0, perPage: 1 });
  await Promise.all([ask(), ask(), ask()]);
  expect(sent.filter((c) => c === "Bearer t1")).toHaveLength(3);
  expect(sent.filter((c) => c === "Bearer test-key")).toHaveLength(3);
});

test("a token skills.sh refuses is dropped, and the key takes over", async () => {
  const { sent, relayCalls } = web({ refuseTokens: true });
  await step();
  await step();
  expect(sent).toEqual(["Bearer t1", ...Array(4).fill("Bearer test-key")]);
  expect(relayCalls()).toBe(1);
});

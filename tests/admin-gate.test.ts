/**
 * The check behind /dev (src/server/admin/): only a token that Cloudflare Access signed,
 * for this application, opens it. Every action goes through the same door.
 */
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from "jose";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { handleAdmin } from "../src/server/admin/api";

const TEAM = "https://team.cloudflareaccess.com";
const AUDIENCE = "this-app";
const ACTIONS = [
  ["GET", "overview"],
  ["POST", "decide"],
  ["POST", "decide-request"],
  ["POST", "sync"],
  ["DELETE", "anything"],
] as const;

let ours: CryptoKey;
let theirs: CryptoKey;
const db = { prepare: vi.fn(), batch: vi.fn() };
const sync = { create: vi.fn(), get: vi.fn() };

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  ours = pair.privateKey;
  theirs = (await generateKeyPair("RS256")).privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k", alg: "RS256" };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL) => {
      expect(String(url)).toBe(`${TEAM}/cdn-cgi/access/certs`);
      return Response.json({ keys: [jwk] });
    }),
  );
});
beforeEach(() => {
  db.prepare.mockReset();
  sync.create.mockReset();
});

const token = (
  key: CryptoKey,
  { audience = AUDIENCE, issuer = TEAM, expires = "1h" } = {},
) =>
  new SignJWT({ email: "admin@example.com" })
    .setProtectedHeader({ alg: "RS256", kid: "k" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setExpirationTime(expires)
    .sign(key);

const call = (
  method: string,
  action: string,
  headers: Record<string, string> = {},
  access = { team: TEAM, audience: AUDIENCE },
) =>
  handleAdmin(
    new Request(`https://site.test/dev/api/${action}`, { method, headers }),
    { access, db, sync },
  );

test("nothing opens without a token Access signed for this application", async () => {
  const unsigned = `${btoa('{"alg":"none"}')}.${btoa(`{"iss":"${TEAM}","aud":"${AUDIENCE}","exp":9999999999}`)}.`;
  const wrong: Record<string, string | undefined> = {
    "no token": undefined,
    nonsense: "a.b.c",
    unsigned,
    "someone else's key": await token(theirs),
    "another application": await token(ours, { audience: "another-app" }),
    "another team": await token(ours, {
      issuer: "https://evil.cloudflareaccess.com",
    }),
    expired: await token(ours, { expires: "-1m" }),
  };
  for (const [what, jwt] of Object.entries(wrong)) {
    for (const [method, action] of ACTIONS) {
      const response = await call(method, action, {
        origin: "https://site.test",
        ...(jwt && { "cf-access-jwt-assertion": jwt }),
      });
      expect(response.status, `${what}: ${action}`).toBe(403);
    }
  }
  expect(db.prepare).not.toHaveBeenCalled();
  expect(sync.create).not.toHaveBeenCalled();
});

test("a good token means nothing until Access is set up here", async () => {
  const headers = { "cf-access-jwt-assertion": await token(ours) };
  for (const access of [
    { team: "", audience: AUDIENCE },
    { team: TEAM, audience: "" },
  ]) {
    expect((await call("GET", "overview", headers, access)).status).toBe(403);
  }
});

test("the admin gets in, but not from another site's page", async () => {
  const headers = { "cf-access-jwt-assertion": await token(ours) };
  const nothing = {
    first: async () => null,
    all: async () => ({ results: [] }),
  };
  db.prepare.mockReset().mockReturnValue({ ...nothing, bind: () => nothing });
  const answer = await call("GET", "overview", headers);
  expect(answer.status).toBe(200);
  expect(answer.headers.get("cache-control")).toBe("no-store");

  for (const origin of [undefined, "https://evil.test", "null"]) {
    const response = await call("POST", "sync", {
      ...headers,
      ...(origin && { origin }),
    });
    expect(response.status, origin).toBe(403);
    expect(await response.json()).toEqual({ error: "Wrong origin" });
  }
  expect(sync.create).not.toHaveBeenCalled();
});

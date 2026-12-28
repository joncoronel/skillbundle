import { createRemoteJWKSet, jwtVerify } from "jose";

/**
 * Which Cloudflare Access application guards /dev. Neither value is a secret, but
 * without both, nobody is an admin.
 */
export type AccessConfig = {
  /** "https://<team>.cloudflareaccess.com" */
  team: string;
  /** The application's audience tag (AUD). */
  audience: string;
};

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

/**
 * Did Cloudflare Access let this request through to /dev? Access checks the visitor
 * before the Worker runs, and signs a token saying so. Checked here as well, because the
 * Worker also answers on addresses that Access doesn't guard.
 *
 * Not `ctx.access`, Cloudflare's shortcut: a Worker with static assets, as this one is,
 * doesn't get it (Cloudflare's "ctx.access limitations").
 */
export async function isAdmin(
  request: Request,
  { team, audience }: AccessConfig,
): Promise<boolean> {
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token || !team || !audience) return false;
  let keys = keySets.get(team);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${team}/cdn-cgi/access/certs`));
    keySets.set(team, keys);
  }
  try {
    await jwtVerify(token, keys, {
      issuer: team,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["exp"],
    });
    return true;
  } catch (e) {
    console.warn("admin: refused an Access token", String(e));
    return false;
  }
}

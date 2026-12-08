import { createServerFn } from "@tanstack/react-start";
import { getRequestUrl } from "@tanstack/react-start/server";
import { createClerkClient, verifyToken } from "@clerk/backend";
import type { BackendSession } from "@/components/auth/settings/sessions-tab";

/**
 * The settings page's two server actions on Workers
 * (app/(main)/settings/actions.ts on Next): list your active sessions, and
 * revoke one. They need Clerk's secret key, so they run on the server.
 *
 * The Start app reads no session cookie on the server, so the browser sends
 * its Clerk session token in the call (src/shims/settings-actions.ts), and
 * this verifies it before doing anything: signature via Clerk's JWKS, and
 * `azp` (the site the token was issued on) must be this request's own origin,
 * so a token minted on another site is refused. POST, so never cached.
 *
 * Needs CLERK_SECRET_KEY on the Worker (`wrangler secret put`).
 */

async function userIdFrom(token: unknown): Promise<string> {
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) throw new Error("CLERK_SECRET_KEY is not set");
  if (typeof token !== "string" || !token) throw new Error("Not authenticated");
  const claims = await verifyToken(token, {
    secretKey,
    authorizedParties: [getRequestUrl().origin],
  }).catch(() => null);
  if (!claims?.sub) throw new Error("Not authenticated");
  return claims.sub;
}

function clerk() {
  return createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });
}

export const getSessionsFn = createServerFn({ method: "POST" })
  .validator((input: { token: string }) => input)
  .handler(async ({ data }): Promise<BackendSession[]> => {
    const userId = await userIdFrom(data.token);
    const response = await clerk().sessions.getSessionList({
      userId,
      status: "active",
      limit: 50,
    });
    return response.data.map((session) => ({
      id: session.id,
      status: session.status,
      lastActiveAt: session.lastActiveAt,
      createdAt: session.createdAt,
      latestActivity: session.latestActivity
        ? {
            deviceType: session.latestActivity.deviceType,
            browserName: session.latestActivity.browserName,
            browserVersion: session.latestActivity.browserVersion,
            ipAddress: session.latestActivity.ipAddress,
            city: session.latestActivity.city,
            country: session.latestActivity.country,
            isMobile: session.latestActivity.isMobile,
          }
        : null,
    }));
  });

export const revokeSessionFn = createServerFn({ method: "POST" })
  .validator((input: { token: string; sessionId: string }) => input)
  .handler(async ({ data }) => {
    const userId = await userIdFrom(data.token);
    if (typeof data.sessionId !== "string") throw new Error("Invalid session");
    const client = clerk();
    const session = await client.sessions.getSession(data.sessionId);
    if (session.userId !== userId) {
      throw new Error("Not authorized to revoke this session");
    }
    await client.sessions.revokeSession(data.sessionId);
  });

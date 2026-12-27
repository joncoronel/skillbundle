// Getting a skills.sh token from our relay on Vercel. The why is in skillsAuth.ts.
// Apart from it because the jobs Worker uses this too (jobs/src/skills-auth.ts), and
// can't load Convex's own modules.

/**
 * Refuse to hand out a token this close to its expiry. A sync action can run
 * for minutes across many upstream calls, so a token that is valid at the top
 * of the handler needs to still be valid at the bottom. 15 minutes out of a 2h
 * lifetime; keep it well under the hourly refresh interval or every token
 * spends part of its life unusable.
 */
export const EXPIRY_MARGIN_MS = 15 * 60 * 1000;

/**
 * The single definition of "this cached token is safe to send".
 *
 * Exported because four places need the answer (`loadSkillsAuth` in skillsAuth.ts,
 * the jobs Worker's `skillsAuth` in jobs/src/skills-auth.ts, the check on what the
 * relay sent below, and the /dev readout) and a hand-copied comparison in each is
 * how the dashboard silently stops describing what the sync does.
 */
export function isTokenUsable(
  token: { expiresAt: number } | null | undefined,
  now: number = Date.now(),
): boolean {
  return !!token && token.expiresAt - EXPIRY_MARGIN_MS > now;
}

export type RelayToken = { token: string; expiresAt: number };

/**
 * Ask the relay for a fresh OIDC token. Throws with a readable message
 * on any failure — the caller records it so /dev can show why we're on the key.
 */
export async function fetchRelayToken(): Promise<RelayToken> {
  const url = process.env.SKILLS_TOKEN_URL;
  const secret = process.env.SKILLS_TOKEN_SECRET;
  if (!url || !secret) {
    throw new Error("SKILLS_TOKEN_URL / SKILLS_TOKEN_SECRET not configured");
  }

  const res = await fetch(url, {
    method: "POST",
    headers: { "x-skills-token-secret": secret },
    // Do NOT follow redirects. Per the Fetch spec a cross-origin redirect
    // strips only Authorization / Cookie / Proxy-Authorization, so a custom
    // header like ours rides along to wherever the hop points. This secret
    // gates a credential-minting endpoint, and the request would still
    // succeed, so the leak would be invisible.
    //
    // What a 3xx then looks like is runtime-dependent, so the check below
    // accepts both shapes. MEASURED on the Convex runtime, Aug 2026, by
    // pointing a dev deployment's SKILLS_TOKEN_URL at the www host (which 308s
    // to the apex) and running this action: it reports `relay 308:
    // Redirecting...`, i.e. the real status, NOT the spec's opaque
    // `status: 0`. The hop is genuinely not followed, so the secret does not
    // leak either way. Browser/edge fetch does return the opaque 0 form, which
    // is what `convex/githubOnlyAudit.ts` describes.
    redirect: "manual",
    // Fail fast rather than pinning the action open until Convex's timeout.
    signal: AbortSignal.timeout(10_000),
  });

  // `status === 0` is the opaque-redirect form; a literal 3xx is what the
  // Convex runtime actually returns. Accept both rather than betting on one.
  if (res.status === 0 || (res.status >= 300 && res.status < 400)) {
    throw new Error(
      // Renders verbatim on /dev via lastRefreshError, so it follows the same
      // plain-prose copy convention as the panel itself.
      `relay redirected (${res.status}); SKILLS_TOKEN_URL (${url}) is not the canonical host. ` +
        `The secret is deliberately not forwarded across the hop. Point it at the host that answers directly.`,
    );
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`relay ${res.status}: ${body.slice(0, 200)}`);
  }

  const data = (await res.json()) as Partial<RelayToken>;
  if (typeof data.token !== "string" || !data.token) {
    throw new Error("relay returned no token");
  }
  if (typeof data.expiresAt !== "number" || !Number.isFinite(data.expiresAt)) {
    throw new Error("relay returned no usable expiresAt");
  }
  if (!isTokenUsable({ expiresAt: data.expiresAt })) {
    // Already inside the margin: storing it would guarantee an immediate
    // fallback, and the real problem (clock skew, or a relay handing out stale
    // tokens) should surface here rather than as mystery key usage later.
    throw new Error(
      `relay returned a token expiring at ${new Date(data.expiresAt).toISOString()}`,
    );
  }
  return { token: data.token, expiresAt: data.expiresAt };
}

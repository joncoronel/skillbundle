/**
 * Getting a skills.sh token from our relay on Vercel, for jobs/src/skills-auth.ts.
 *
 * skills.sh's documented credential is a Vercel OIDC token, which only code running on
 * Vercel can make. The relay is `skills-token-relay/`, deployed by hand
 * (`pnpm deploy:relay`) to the Vercel project the Next app used, because skills.sh
 * checks the token's team and project. A token lasts 2 hours (measured; the docs' 12
 * hours is what `vercel env pull` writes locally).
 *
 * The old `SKILLS_SH_API_KEY` (`sk_live_`) is the fallback. It still works, but it is
 * gone from skills.sh's docs and gets none of the documented rate-limit headers. The
 * token is the main path on purpose: a fallback that never runs is broken on the day
 * it is needed.
 */

/**
 * Refuse to hand out a token this close to its expiry. A step can run for minutes
 * across many upstream calls, so a token that is valid when it starts needs to still
 * be valid when it ends.
 */
export const EXPIRY_MARGIN_MS = 15 * 60 * 1000;

/**
 * The single definition of "this cached token is safe to send".
 *
 * Both the job and the check below on what the relay sent need the answer.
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
 * on any failure.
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
    // accepts both shapes: the real status, or the spec's opaque `status: 0`. The
    // hop isn't followed either way, so the secret doesn't leak.
    redirect: "manual",
    // Fail fast rather than holding up the step.
    signal: AbortSignal.timeout(10_000),
  });

  if (res.status === 0 || (res.status >= 300 && res.status < 400)) {
    throw new Error(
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

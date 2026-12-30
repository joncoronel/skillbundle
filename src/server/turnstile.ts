import type { TurnstileAction } from "@/lib/turnstile";

/**
 * Server-side check of a Turnstile token (src/lib/turnstile.tsx), per
 * Cloudflare's docs (developers.cloudflare.com/turnstile/get-started/
 * server-side-validation): POST it with the secret and the visitor's IP to
 * siteverify, and accept it only if it succeeded for the action the widget
 * set. A token is single-use and lives 300 seconds; siteverify enforces both.
 *
 * - "ok": a human, as far as Turnstile can tell.
 * - "refused": no token, a bad or reused token, or the wrong action.
 * - "unavailable": siteverify couldn't be reached. Treated as a refusal by
 *   the caller.
 * - "off": no TURNSTILE_SECRET_KEY on this deployment, so nothing to check
 *   with. The caller proceeds. Set the secret
 *   (`cf workers secrets update TURNSTILE_SECRET_KEY`) on every real deployment.
 */
export type TurnstileOutcome = "ok" | "refused" | "unavailable" | "off";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstile(
  token: string | null,
  ip: string | undefined,
  expectedAction: TurnstileAction,
): Promise<TurnstileOutcome> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return "off";
  if (!token || token.length > 2048) return "refused";

  try {
    const res = await fetch(SITEVERIFY, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret,
        response: token,
        ...(ip ? { remoteip: ip } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const outcome = (await res.json()) as {
      success: boolean;
      action?: string;
      "error-codes"?: string[];
      metadata?: { result_with_testing_key?: boolean };
    };
    if (!outcome.success) {
      console.warn("turnstile: refused", outcome["error-codes"]);
      return "refused";
    }
    // Cloudflare's test keys (local dev) answer with no action at all. The
    // always-pass test secret accepts any token anyway, so checking the
    // action there would only break local testing.
    if (outcome.metadata?.result_with_testing_key) return "ok";
    if (outcome.action !== expectedAction) {
      console.warn("turnstile: wrong action", outcome.action);
      return "refused";
    }
    return "ok";
  } catch (e) {
    console.error("turnstile: siteverify failed", e);
    return "unavailable";
  }
}

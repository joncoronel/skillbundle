import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { BOT_REFUSED } from "@/lib/repo-match";
import {
  INVALID_URL_RESULT,
  isValidRepoUrl,
  runSignedOutRepoMatch,
  SIGNED_OUT_UNAVAILABLE_RESULT,
  type SignedOutRepoMatch,
} from "@/lib/signed-out-repo-match";
import { getTurnstileToken, TURNSTILE_ACTION } from "~/lib/turnstile";
import { verifyTurnstile } from "./turnstile";

/**
 * Signed-out repo matching on Workers (app/(main)/actions.ts on Next). A POST
 * server function, so it is never cached.
 *
 * Bots are screened with Cloudflare Turnstile before anything is spent
 * (src/lib/turnstile.tsx in the browser, ./turnstile.ts here), where Next
 * used Vercel's BotID. The refusal is Next's: BOT_REFUSED, which the Match
 * repo UI turns into its sign-in prompt. Convex's per-visitor allowance
 * still applies on top.
 *
 * The IP comes from CF-Connecting-IP, which Cloudflare sets and a visitor
 * can't. On Workers, x-real-ip and x-forwarded-for are whatever the visitor
 * sent, so trusting them would let a bot pick a fresh visitor key, and a
 * fresh free allowance, per request.
 */
const analyzeRepoSignedOutFn = createServerFn({ method: "POST" })
  // A public POST endpoint: the input is untrusted.
  .validator((input: { repoUrl: string; token: string | null }) => ({
    repoUrl: typeof input?.repoUrl === "string" ? input.repoUrl : "",
    token: typeof input?.token === "string" ? input.token : null,
  }))
  .handler(async ({ data }): Promise<SignedOutRepoMatch> => {
    if (!isValidRepoUrl(data.repoUrl)) return INVALID_URL_RESULT;
    const ip = getRequestHeader("cf-connecting-ip")?.trim();

    const check = await verifyTurnstile(data.token, ip, TURNSTILE_ACTION);
    if (check === "unavailable") return SIGNED_OUT_UNAVAILABLE_RESULT;
    if (check === "refused") {
      return {
        ok: false,
        code: BOT_REFUSED,
        message: "This request looked automated. Sign in to match repos.",
      };
    }

    return runSignedOutRepoMatch(data.repoUrl, ip || "unknown");
  });

/** Same call shape as the Next server action, so components import this
 *  through the `@/app/(main)/actions` alias in vite.config.mts unchanged.
 *  Gets a fresh Turnstile token first, in the browser. */
export async function analyzeRepoSignedOut(
  repoUrl: string,
): Promise<SignedOutRepoMatch> {
  const token = await getTurnstileToken();
  return analyzeRepoSignedOutFn({ data: { repoUrl, token } });
}

export type { SignedOutRepoMatch };

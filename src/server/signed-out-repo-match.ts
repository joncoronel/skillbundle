import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import {
  INVALID_URL_RESULT,
  isValidRepoUrl,
  runSignedOutRepoMatch,
  type SignedOutRepoMatch,
} from "@/lib/signed-out-repo-match";

/**
 * Signed-out repo matching on Workers (app/(main)/actions.ts on Next). A POST
 * server function, so it is never cached.
 *
 * The IP comes from CF-Connecting-IP, which Cloudflare sets and a visitor
 * can't. On Workers, x-real-ip and x-forwarded-for are whatever the visitor
 * sent, so trusting them would let a bot pick a fresh visitor key, and a
 * fresh free allowance, per request.
 *
 * No bot check yet: BotID is Vercel-only. Convex's per-visitor allowance is
 * the only limit until Turnstile replaces it (docs/tanstack-start-migration.md).
 */
const analyzeRepoSignedOutFn = createServerFn({ method: "POST" })
  .validator((repoUrl: string) => repoUrl)
  .handler(async ({ data: repoUrl }): Promise<SignedOutRepoMatch> => {
    if (!isValidRepoUrl(repoUrl)) return INVALID_URL_RESULT;
    const ip = getRequestHeader("cf-connecting-ip")?.trim() || "unknown";
    return runSignedOutRepoMatch(repoUrl, ip);
  });

/** Same call shape as the Next server action, so components import this
 *  through the `@/app/(main)/actions` alias in vite.config.mts unchanged. */
export function analyzeRepoSignedOut(
  repoUrl: string,
): Promise<SignedOutRepoMatch> {
  return analyzeRepoSignedOutFn({ data: repoUrl });
}

export type { SignedOutRepoMatch };

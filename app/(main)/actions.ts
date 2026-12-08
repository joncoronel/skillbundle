"use server";

import { headers } from "next/headers";
import { checkBotId } from "botid/server";
import { BOT_REFUSED } from "@/lib/repo-match";
import { clientIp } from "@/lib/visitor-key";
import {
  INVALID_URL_RESULT,
  isValidRepoUrl,
  runSignedOutRepoMatch,
  SIGNED_OUT_UNAVAILABLE_RESULT,
  type SignedOutRepoMatch,
} from "@/lib/signed-out-repo-match";

export type { SignedOutRepoMatch } from "@/lib/signed-out-repo-match";

/**
 * Signed-out repo matching on Vercel: checks BotID, then hands the visitor's
 * IP (Vercel's x-real-ip) to the shared lib/signed-out-repo-match.ts. Invoked
 * from the home page, which is why instrumentation-client.ts protects
 * `POST /`. The TanStack Start version is src/server/signed-out-repo-match.ts.
 */
export async function analyzeRepoSignedOut(
  repoUrl: string,
): Promise<SignedOutRepoMatch> {
  // Server actions are public POST endpoints; the argument is untrusted.
  if (!isValidRepoUrl(repoUrl)) return INVALID_URL_RESULT;

  let isBot: boolean;
  try {
    ({ isBot } = await checkBotId());
  } catch (e) {
    // It throws off Vercel (no OIDC token, e.g. the e2e `next start`), so only
    // a throw on Vercel refuses.
    if (process.env.VERCEL) {
      console.error("analyzeRepoSignedOut: checkBotId failed", e);
      return SIGNED_OUT_UNAVAILABLE_RESULT;
    }
    isBot = false;
  }
  if (isBot) {
    return {
      ok: false,
      code: BOT_REFUSED,
      message: "This request looked automated. Sign in to match repos.",
    };
  }

  return runSignedOutRepoMatch(repoUrl, clientIp(await headers()));
}

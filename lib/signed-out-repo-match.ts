import "@tanstack/react-start/server-only";
import { fetchAction } from "@/lib/convex-server";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import type { AnalyzeRepoResult } from "@/convex/recommendations";
import {
  extractRepoSlug,
  SIGNED_OUT_CODES,
  SIGNED_OUT_UNAVAILABLE,
  type SignedOutCode,
} from "@/lib/repo-match";
import { visitorKey } from "@/lib/visitor-key";

/**
 * Signed-out repo matching, after the bot check: validate the URL, hash the
 * visitor's IP into a key, call `analyzeRepoAnonymous` with REPO_MATCH_SECRET,
 * and turn Convex's refusals into results. It goes through the site because
 * the allowance is per IP, and Convex can't see the IP.
 *
 * Shared by the Next server action (app/(main)/actions.ts, BotID plus Vercel's
 * x-real-ip) and the TanStack Start server function
 * (src/server/signed-out-repo-match.ts, Cloudflare's CF-Connecting-IP). Each
 * caller owns the two things that differ by host: the bot check and where the
 * IP comes from.
 */

/** Errors are masked in production, so refusals are returned, not thrown. */
export type SignedOutRepoMatch =
  | { ok: true; result: AnalyzeRepoResult }
  | { ok: false; code: SignedOutCode; message: string };

export const SIGNED_OUT_UNAVAILABLE_RESULT: SignedOutRepoMatch = {
  ok: false,
  code: SIGNED_OUT_UNAVAILABLE,
  message:
    "Repo matching isn't available signed out right now. Sign in to use it.",
};

/** The argument arrives from a public endpoint, so it is untrusted. */
export function isValidRepoUrl(repoUrl: unknown): repoUrl is string {
  return (
    typeof repoUrl === "string" &&
    repoUrl.length <= 500 &&
    extractRepoSlug(repoUrl) !== null
  );
}

export const INVALID_URL_RESULT: SignedOutRepoMatch = {
  ok: false,
  code: "invalid_url",
  message: "Invalid GitHub URL",
};

export async function runSignedOutRepoMatch(
  repoUrl: string,
  ip: string,
): Promise<SignedOutRepoMatch> {
  const secret = process.env.REPO_MATCH_SECRET;
  if (!secret) {
    console.error("analyzeRepoSignedOut: REPO_MATCH_SECRET is not set");
    return SIGNED_OUT_UNAVAILABLE_RESULT;
  }

  try {
    const result = await fetchAction(api.recommendations.analyzeRepoAnonymous, {
      repoUrl,
      visitorKey: visitorKey(ip, secret),
      secret,
    });
    return { ok: true, result };
  } catch (e) {
    if (e instanceof ConvexError) {
      const data = e.data as { code?: unknown; message?: unknown } | string;
      const raw = typeof data === "object" ? data?.code : undefined;
      const message =
        typeof data === "object" && typeof data?.message === "string"
          ? data.message
          : "Something went wrong analyzing this repository. Please try again.";
      if (raw === "unauthorized") {
        // Secret mismatch between the site and Convex: config, not the visitor.
        console.error("analyzeRepoSignedOut: REPO_MATCH_SECRET mismatch");
        return SIGNED_OUT_UNAVAILABLE_RESULT;
      }
      const code = SIGNED_OUT_CODES.find((c) => c === raw) ?? "failed";
      return { ok: false, code, message };
    }
    console.error("analyzeRepoSignedOut failed", e);
    return {
      ok: false,
      code: "failed",
      message:
        "Something went wrong analyzing this repository. Please try again.",
    };
  }
}

import "@tanstack/react-start/server-only";
import { matchRepo, type AnalyzeRepoResult } from "@shared/repoMatch";
import { database, vectors } from "@/server/d1/bindings";
import { MatchRefusal } from "@/server/d1/match-limits";
import { d1MatchBackend } from "@/server/d1/repo-match";
import {
  extractRepoSlug,
  MATCH_CODES,
  MATCH_UNAVAILABLE,
  type MatchCode,
} from "@/lib/repo-match";
import { visitorKey } from "@/lib/visitor-key";

/**
 * Repo matching, after the bot check: hash the visitor's IP into a key, which the
 * limits are counted by, and match. Refusals come back as results.
 *
 * Called by the server function in src/server/repo-match.ts, which
 * owns the two things that depend on the host: the bot check and where the IP
 * comes from (Cloudflare's CF-Connecting-IP).
 */

/** Errors are masked in production, so refusals are returned, not thrown. */
export type RepoMatch =
  | { ok: true; result: AnalyzeRepoResult }
  | { ok: false; code: MatchCode; message: string };

export const MATCH_UNAVAILABLE_RESULT: RepoMatch = {
  ok: false,
  code: MATCH_UNAVAILABLE,
  message: "Repo matching isn't available right now. Please try again later.",
};

/** The argument arrives from a public endpoint, so it is untrusted. */
export function isValidRepoUrl(repoUrl: unknown): repoUrl is string {
  return (
    typeof repoUrl === "string" &&
    repoUrl.length <= 500 &&
    extractRepoSlug(repoUrl) !== null
  );
}

export const INVALID_URL_RESULT: RepoMatch = {
  ok: false,
  code: "invalid_url",
  message: "Invalid GitHub URL",
};

export async function runRepoMatch(
  repoUrl: string,
  ip: string,
): Promise<RepoMatch> {
  const secret = process.env.REPO_MATCH_SECRET;
  if (!secret) {
    console.error("analyzeRepo: REPO_MATCH_SECRET is not set");
    return MATCH_UNAVAILABLE_RESULT;
  }

  const visitor = visitorKey(ip, secret);
  try {
    const backend = d1MatchBackend(database(), vectors(), visitor);
    return { ok: true, result: await matchRepo(repoUrl, backend) };
  } catch (e) {
    if (e instanceof MatchRefusal) {
      return { ok: false, code: matchCode(e.code), message: e.message };
    }
    console.error("analyzeRepo failed", e);
    return {
      ok: false,
      code: "failed",
      message:
        "Something went wrong analyzing this repository. Please try again.",
    };
  }
}

function matchCode(raw: unknown): MatchCode {
  return MATCH_CODES.find((c) => c === raw) ?? "failed";
}

// Repo-match policy: the demo repo, the daily allowance, and the error codes a
// refusal carries. Shared by the Convex backend and the client so the two can't
// drift.

/** The repo shown in the repo-mode empty state's "Try it" button. */
export const EXAMPLE_REPO_SLUG = "shadcn-ui/ui";
export const EXAMPLE_REPO_URL = `https://github.com/${EXAMPLE_REPO_SLUG}`;

/**
 * Successful fresh matches a visitor gets per IP, refilling over a rolling day
 * (convex/lib/matchLimits.ts). Errors, cached results and the demo repo don't count.
 */
export const ANON_DAILY_ANALYSES = 5;

// Codes on the ConvexErrors the repo-match gates throw. Here so the client can
// match on them without importing server code.

/** The visitor has used their ANON_DAILY_ANALYSES. */
export const ANON_LIMIT = "repo_match_anon_limit" as const;
/** The server function's Turnstile check refused the request. */
export const BOT_REFUSED = "repo_match_bot" as const;
/** The visitor cancelled the Turnstile check, so nothing was sent. Returned
 *  in the browser (src/server/repo-match.ts), not by the server. */
export const CHECK_CANCELLED = "repo_match_check_cancelled" as const;
/** Repo matching is misconfigured on this deployment (no secret). */
export const MATCH_UNAVAILABLE = "repo_match_unavailable" as const;

/** The run's error when the repo can't be read: missing, private, or GitHub
 *  didn't answer. A result, not a refusal, so it carries no code. */
export const REPO_UNREADABLE = "Could not fetch repository details";

/** The query one repo's match is cached under. */
export function repoMatchQueryKey(repoUrl: string) {
  return ["repo", "analyze", repoUrl.trim()] as const;
}

/** Every code the server function returns. */
export const MATCH_CODES = [
  ANON_LIMIT,
  BOT_REFUSED,
  MATCH_UNAVAILABLE,
  CHECK_CANCELLED,
  "rate_limited",
  "invalid_url",
  "failed",
] as const;
export type MatchCode = (typeof MATCH_CODES)[number];

// Lowercased `owner/repo` slugs anyone can analyze for free.
const DEMO_REPO_SLUGS: ReadonlySet<string> = new Set([EXAMPLE_REPO_SLUG]);

/** True when this owner/repo is on the free demo allowlist (case-insensitive). */
export function matchesDemoRepo(owner: string, repo: string): boolean {
  return DEMO_REPO_SLUGS.has(`${owner.toLowerCase()}/${repo.toLowerCase()}`);
}

// GitHub owner/repo names are [A-Za-z0-9._-] — the same charset the server's
// isSafeRepoPath (convex/lib/github.ts REPO_SEGMENT) enforces, so "repo-shaped"
// here can't be looser than what the server accepts. Both patterns are anchored
// at the start (host match stays case-insensitive): an anchored, charset-bound
// pattern rejects a repo link buried in prose, a look-alike host like
// `mygithub.com/a/b`, and a URL missing its repo segment (`github.com/owner`) —
// all of which an unanchored `[^/]+` pattern would wave through.
const GITHUB_URL_RE =
  /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)/i;
const BARE_SLUG_RE = /^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/;

// "."/".." pass the charset but are path-unsafe (they'd traverse the API path);
// isSafeRepoPath rejects them server-side, so reject them here too.
function toRepo(
  owner: string,
  repo: string,
): { owner: string; repo: string } | null {
  const unsafe = (s: string) => s === "." || s === "..";
  if (unsafe(owner) || unsafe(repo)) return null;
  return { owner, repo };
}

/**
 * Extract `{ owner, repo }` from a GitHub URL or a bare `owner/repo` slug.
 * This is THE canonical parser: `convex/lib/repoMatch.ts` and the composer's
 * repo-shape check both call it, so the server, the demo allowlist, and input
 * validation can never disagree. Returns null when the input isn't repo-shaped.
 */
export function extractRepoSlug(
  input: string,
): { owner: string; repo: string } | null {
  // Drop the query/fragment BEFORE stripping `.git` — otherwise a URL like
  // `…/ui.git#readme` keeps its suffix (it's no longer at the end) and parses
  // as repo `ui.git`, which would miss the allowlist and charge a demo run
  // against the caller's allowance.
  let cleaned = input.trim().split("?")[0].split("#")[0];
  cleaned = cleaned.replace(/\/+$/, "").replace(/\.git$/, "");

  const url = cleaned.match(GITHUB_URL_RE);
  if (url) return toRepo(url[1], url[2]);

  // A github.com-looking input that didn't match the anchored URL form is a
  // malformed URL, not a bare slug — don't salvage it as owner="github.com".
  if (/github\.com/i.test(cleaned)) return null;

  const bare = cleaned.match(BARE_SLUG_RE);
  if (bare) return toRepo(bare[1], bare[2]);
  return null;
}

/** Whether this input is the free demo repo. It costs nothing to answer, so it
 *  skips the bot check and the allowance. */
export function isDemoRepoInput(input: string): boolean {
  const parsed = extractRepoSlug(input);
  return !!parsed && matchesDemoRepo(parsed.owner, parsed.repo);
}

/** The key a repo is cached under: GitHub names ignore case. */
export function repoMatchKey(owner: string, repo: string): string {
  return `${owner.toLowerCase()}/${repo.toLowerCase()}`;
}

/**
 * Typed client for the skills.sh v1 API.
 *
 * Docs: https://skills.sh/docs/api
 *
 * Auth: every call takes a `SkillsAuth` from `loadSkillsAuth(ctx)` (see
 * lib/skillsAuth.ts), or in the jobs Worker from jobs/src/skills-auth.ts, which
 * carries BOTH credentials. The documented one is a Vercel OIDC token from our relay on Vercel (`skills-token-relay/`); the
 * legacy `SKILLS_SH_API_KEY` is the fallback. This module reads no environment of its own,
 * so what a call sends is fully determined by the object handed to it.
 *
 * There is no unauthenticated tier. Measured Aug 2026: the listing, search,
 * detail and curated endpoints all 401 with `authentication_required` when
 * called with no credential. (The audit endpoint still answers unauthenticated,
 * but that looks like an enforcement gap rather than a promise — don't plan
 * around it.)
 */

// Hit www.skills.sh directly: the apex domain 307-redirects to www, and both
// fetch() and curl drop the Authorization header on cross-host redirects.
// Calling apex with a key produces a misleading 401 "authentication_required"
// response from the www host (which never saw the key).
const BASE_URL = "https://www.skills.sh/api/v1";

export class SkillsApiRateLimitError extends Error {
  retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super(`skills.sh API rate limited; retry after ${retryAfterSeconds}s`);
    this.name = "SkillsApiRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class SkillsApiNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SkillsApiNotFoundError";
  }
}

/**
 * Both credentials were rejected (or the only one we had was). Distinct from a
 * generic error because retrying is the one thing that cannot help: an
 * unauthenticated request is unauthenticated on every attempt. Without this
 * class `withTransientRetry` treats an auth failure as a blip and triples every
 * call in the run.
 */
export class SkillsApiAuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "SkillsApiAuthError";
    this.status = status;
  }
}

/**
 * Credentials for a batch of skills.sh calls, loaded once per action by
 * `loadSkillsAuth(ctx)` and threaded through every call that action makes.
 *
 * Holds BOTH credentials so a reader can tell what a request will send without
 * also knowing the deployment's environment. `oidcToken: null` means the legacy
 * key carries the request; both null means the call goes out unauthenticated
 * and will 401.
 *
 * Deliberately mutable: `request()` clears `oidcToken` the first time skills.sh
 * rejects it, so the rest of the action skips straight to the key instead of
 * re-proving the same rejection on every one of thousands of calls.
 */
export type SkillsAuth = {
  oidcToken: string | null;
  apiKey: string | null;
  /**
   * Invoked the first time skills.sh rejects the OIDC token, so the fallback
   * becomes visible on /dev instead of only in the logs. Once per `SkillsAuth`,
   * however many requests were on their way.
   */
  onOidcRejected?: (status: number) => Promise<void>;
};

function headersFor(credential: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": "SkillBundle",
  };
  if (credential) headers.Authorization = `Bearer ${credential}`;
  return headers;
}

function isAuthStatus(status: number): boolean {
  return status === 401 || status === 403;
}

/** Covers the body too, and a skill's files can be megabytes. */
const TIMEOUT_MS = 30_000;

async function request<T>(path: string, auth: SkillsAuth): Promise<T> {
  const url = `${BASE_URL}${path}`;

  // What THIS request sends. Another one running at the same time can clear
  // `auth.oidcToken` before the answer to this one arrives, and it still has to
  // fall back to the key then.
  const sentToken = auth.oidcToken;
  let res = await fetch(url, {
    headers: headersFor(sentToken ?? auth.apiKey),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  // Body of a rejected first attempt, read once. Kept because when there is no
  // key to fall back to, `res` below IS this response and its body is already
  // consumed — re-reading it would throw instead of reporting the rejection.
  let rejectedBody: string | null = null;

  // Handle an OIDC rejection whether or not a fallback is available. The
  // recording deliberately sits OUTSIDE the `auth.apiKey` check: once the
  // legacy key is retired (the stated end state — see lib/skillsAuth.ts), this
  // is the only place that learns skills.sh has started refusing our tokens,
  // and /dev would otherwise show a green OIDC badge while every call 401s.
  //
  // Note this fires only on an auth status. Retrying a 429 with a second
  // credential would just spend both on the same per-(team, project) limit, and
  // retrying a 5xx is withTransientRetry's job.
  if (isAuthStatus(res.status) && sentToken) {
    rejectedBody = await res.text().catch(() => "");
    // Only for the first of the requests that were on their way.
    if (auth.oidcToken === sentToken) {
      // Clear it before reporting: this is what stops the next few thousand calls
      // in this action from repeating the rejected request.
      auth.oidcToken = null;
      console.error(
        auth.apiKey
          ? `skills.sh rejected the OIDC token (${res.status}: ${rejectedBody.slice(0, 200)}); falling back to the legacy API key for the rest of this action`
          : `skills.sh rejected the OIDC token (${res.status}: ${rejectedBody.slice(0, 200)}) and no legacy API key is configured`,
      );
      await auth.onOidcRejected?.(res.status);
    }
    if (auth.apiKey) {
      res = await fetch(url, {
        headers: headersFor(auth.apiKey),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      rejectedBody = null; // fresh response; its body is unread
    }
  }

  if (res.status === 429) {
    const retryAfter = parseInt(res.headers.get("Retry-After") ?? "60", 10);
    throw new SkillsApiRateLimitError(
      Number.isFinite(retryAfter) ? retryAfter : 60,
    );
  }
  if (res.status === 404) {
    throw new SkillsApiNotFoundError(`skills.sh API 404: ${path}`);
  }
  if (isAuthStatus(res.status)) {
    const body = rejectedBody ?? (await res.text().catch(() => ""));
    throw new SkillsApiAuthError(
      res.status,
      `skills.sh API ${res.status} on ${path} (no credential accepted): ${body.slice(0, 200)}`,
    );
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(
      `skills.sh API ${res.status} on ${path}: ${body.slice(0, 200)}`,
    );
  }
  return (await res.json()) as T;
}

/**
 * Run an API call with short inline retries for transient failures (5xx,
 * timeouts, network blips). Rate limits and 404s are bubbled up unchanged
 * so the caller can handle them on the fast path. At our scale a single
 * upstream hiccup shouldn't retire a row to the 7-day refresh limbo —
 * 2-3 attempts catches almost all transient cases.
 */
export async function withTransientRetry<T>(
  fn: () => Promise<T>,
  maxAttempts = 3,
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof SkillsApiRateLimitError) throw e;
      if (e instanceof SkillsApiNotFoundError) throw e;
      // Retrying an auth failure just triples the requests and the log lines.
      if (e instanceof SkillsApiAuthError) throw e;
      lastErr = e;
      if (attempt < maxAttempts) {
        // Linear backoff: 500ms, 1000ms. Keeps total worst-case wait under
        // 1.5s per skill so a flaky upstream doesn't blow the chain timing.
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
      }
    }
  }
  throw lastErr;
}

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

/** Common skill object shape returned by listing/search/curated endpoints. */
export interface V1Skill {
  id: string; // "{source}/{slug}"
  slug: string;
  name: string;
  source: string; // "owner/repo" or "domain.com"
  installs: number;
  sourceType: "github" | "well-known";
  installUrl: string | null;
  url: string;
  isDuplicate?: boolean;
  // Hot view only:
  installsYesterday?: number;
  change?: number;
}

interface V1Pagination {
  page: number;
  perPage: number;
  total: number;
  hasMore: boolean;
}

// ---------------------------------------------------------------------------
// GET /api/v1/skills (paginated leaderboard)
// ---------------------------------------------------------------------------

export type LeaderboardView = "all-time" | "trending" | "hot";

export async function listSkills(
  auth: SkillsAuth,
  opts: {
    view?: LeaderboardView;
    page?: number;
    perPage?: number;
  },
): Promise<{ data: V1Skill[]; pagination: V1Pagination }> {
  const params = new URLSearchParams();
  if (opts.view) params.set("view", opts.view);
  if (opts.page !== undefined) params.set("page", String(opts.page));
  if (opts.perPage !== undefined) params.set("per_page", String(opts.perPage));
  const qs = params.toString();
  return request(`/skills${qs ? `?${qs}` : ""}`, auth);
}

// ---------------------------------------------------------------------------
// GET /api/v1/skills/{source}/{skill} (detail with files)
// ---------------------------------------------------------------------------

export interface V1SkillDetail {
  id: string;
  source: string;
  slug: string;
  installs: number;
  hash: string | null;
  files: Array<{ path: string; contents: string }> | null;
}

/**
 * Fetch full detail for a skill. `source` is "owner/repo" or "domain.com".
 * `slug` may itself contain slashes (e.g. "a/b-test-analysis" for skills named
 * "A/B Test Analysis"), so it MUST be percent-encoded — the API parser splits
 * the path and counts segments before decoding, so a literal "/" in the slug
 * gets misrouted as a 400 invalid_path.
 */
export async function getSkillDetail(
  auth: SkillsAuth,
  source: string,
  slug: string,
): Promise<V1SkillDetail> {
  return request(
    `/skills/${encodeSource(source)}/${encodeURIComponent(slug)}`,
    auth,
  );
}

/**
 * Percent-encode a source's segments while keeping the "owner/repo" separator.
 * `source` reaches here from user input (`parseSkillInput` splits on "/" and
 * validates nothing else), so an unencoded "?" or "#" in it would terminate
 * the path and turn the rest of the request into a query string or fragment —
 * a different endpoint than the caller asked for.
 */
function encodeSource(source: string): string {
  return source.split("/").map(encodeURIComponent).join("/");
}

/**
 * Memory-lean variant of getSkillDetail. Strips the response down to just the
 * hash + SKILL.md contents before returning, so callers don't hold the full
 * `files[]` array (which can be megabytes for skills with lots of bundled
 * examples/references) through subsequent awaits. Returns nulls if the skill
 * has no snapshot yet OR no SKILL.md file.
 */
export async function getSkillSyncData(
  auth: SkillsAuth,
  source: string,
  slug: string,
): Promise<{ hash: string | null; skillMdContents: string | null }> {
  const detail = await getSkillDetail(auth, source, slug);
  const skillMd = detail.files?.find((f) => f.path === "SKILL.md");
  return {
    hash: detail.hash,
    skillMdContents: skillMd?.contents ?? null,
  };
}

// ---------------------------------------------------------------------------
// GET /api/v1/skills/curated (first-party skills)
// ---------------------------------------------------------------------------

export interface V1CuratedOwner {
  owner: string;
  totalInstalls: number;
  featuredRepo: string;
  featuredSkill: string;
  skills: V1Skill[];
}

export async function getCurated(auth: SkillsAuth): Promise<{
  data: V1CuratedOwner[];
  totalOwners: number;
  totalSkills: number;
  generatedAt: string;
}> {
  return request("/skills/curated", auth);
}

// ---------------------------------------------------------------------------
// GET /api/v1/skills/audit/{source}/{skill}
// ---------------------------------------------------------------------------

export type AuditStatus = "pass" | "warn" | "fail";
export type AuditRiskLevel = "NONE" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface V1AuditEntry {
  provider: string;
  slug: string;
  status: AuditStatus;
  summary: string;
  auditedAt: string;
  riskLevel?: AuditRiskLevel;
  categories?: string[];
}

export interface V1AuditResponse {
  id: string;
  source: string;
  slug: string;
  audits: V1AuditEntry[];
}

export async function getSkillAudits(
  auth: SkillsAuth,
  source: string,
  slug: string,
): Promise<V1AuditResponse> {
  const response = await request<V1AuditResponse>(
    `/skills/audit/${encodeSource(source)}/${encodeURIComponent(slug)}`,
    auth,
  );
  // Taken for "no audits", a broken answer would erase a "fail".
  if (!Array.isArray(response.audits)) {
    throw new Error(`skills.sh sent no audit list for ${source}/${slug}`);
  }
  return response;
}

import { timingSafeEqual } from "node:crypto";

// Hands the jobs Worker a Vercel OIDC token for the skills.sh API.
//
// skills.sh's documented credential is a Vercel OIDC token, and only code
// running on Vercel gets one. The site and the sync run on Cloudflare
// Workers, so this one function is all that stays on Vercel. The jobs Worker
// calls it (jobs/src/skills-auth.ts), keeps the token in memory, and sends it
// upstream itself; the legacy SKILLS_SH_API_KEY is the fallback when this
// fails. Verified Aug 2026 that skills.sh accepts a relayed token: it checks
// the JWT (issuer, audience, an `owner:...:project:...:environment:...`
// subject) and does not require the call to come from Vercel. That subject is
// why this deploys to the same Vercel project the Next app used.
//
// Vercel sends the token to every function call in the `x-vercel-oidc-token`
// header, which is what `getVercelOidcToken()` from @vercel/oidc reads too.
// Reading it directly keeps this file dependency-free.
//
// POST, not GET, so a stray visit or prefetch never reaches it. The shared
// secret is the only gate. The token carries our team and project identity:
// never log it.
//
// Deploy with `pnpm deploy:relay` (README.md in this folder).

export async function POST(request: Request): Promise<Response> {
  const expected = process.env.SKILLS_TOKEN_SECRET;
  const provided = request.headers.get("x-skills-token-secret");
  if (!expected || !provided || !secretsMatch(provided, expected)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const token = request.headers.get("x-vercel-oidc-token");
  if (!token) {
    // OIDC Federation is off for the project (Settings → Security).
    console.error("skills-token: no x-vercel-oidc-token header");
    return Response.json({ error: "oidc_unavailable" }, { status: 503 });
  }

  const expiresAt = decodeExpiry(token);
  if (expiresAt === null) {
    // The caller can't keep a token whose expiry it can't read.
    console.error("skills-token: token has no readable exp claim");
    return Response.json({ error: "malformed_token" }, { status: 503 });
  }

  return Response.json(
    { token, expiresAt },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

/**
 * Constant-time compare. Keep the secret ASCII (`openssl rand -hex 32`): the
 * header arrives as latin1 and the env value as UTF-8, so a non-ASCII secret
 * never matches.
 */
function secretsMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The JWT's `exp` claim in ms, unverified (verifying is skills.sh's job). */
function decodeExpiry(token: string): number | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const json = Buffer.from(payload, "base64url").toString("utf8");
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null;
  }
}

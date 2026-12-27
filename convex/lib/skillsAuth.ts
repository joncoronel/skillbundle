/**
 * Auth for the skills.sh v1 API.
 *
 * skills.sh's documented credential is a Vercel OIDC token, minted per-request
 * inside a Vercel runtime. Our sync runs on Convex crons, which have no Vercel
 * request context, so we can't mint one here. A secret-gated relay on Vercel,
 * `POST /api/skills-token`, mints one for us; this module pulls from it, parks
 * the token in `skillsAuthToken`, and hands it to `skillsApi.ts` for the
 * thousands of upstream calls in between.
 *
 * The relay is `skills-token-relay/` in this repo, deployed by hand
 * (`pnpm deploy:relay`) to the Vercel project the Next app used, because
 * skills.sh checks the token's team and project. It was part of the Next app
 * until the site moved to Cloudflare Workers (Dec 2026); for those few hours
 * every call ran on the legacy key.
 *
 * The runtime token lived 2h (measured; the docs' ~12h figure describes the one
 * `vercel env pull` writes locally, not the one a deployment mints). An hourly
 * cron refreshes it — see crons.ts.
 *
 * The legacy `SKILLS_SH_API_KEY` (`sk_live_`) is the fallback. It still works and skills.sh's own 401 body still
 * names it, but it is absent from their docs and returns none of the
 * documented rate-limit headers, so it is not something to build on. OIDC was
 * deliberately the PRIMARY path: a fallback that never executes is a fallback
 * that is broken on the day it is needed.
 *
 * Env (PRODUCTION Convex deployment only, so dev syncs don't hammer the relay):
 *   SKILLS_TOKEN_URL, the relay's URL
 *   SKILLS_TOKEN_SECRET, which must match the relay's secret of that name
 */

import type { ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { isTokenUsable } from "./relayToken";
import type { SkillsAuth } from "./skillsApi";

/**
 * Load the auth an action should use for every skills.sh call it makes.
 *
 * Call this ONCE per action and thread the result through, rather than calling
 * it per request: it costs a query round-trip, and the sync fans out thousands
 * of upstream calls per run.
 *
 * Deliberately read-only on the token — it never refreshes. Refresh is a
 * scheduled job (`skillsAuth.refreshToken`) precisely so that thousands of
 * parallel actions hitting an expired token can't stampede our own relay. A
 * missing or stale token here is not an outage: it degrades to the legacy key.
 */
export async function loadSkillsAuth(ctx: ActionCtx): Promise<SkillsAuth> {
  const cached = await ctx.runQuery(internal.skillsAuth.getToken, {});
  const apiKey = process.env.SKILLS_SH_API_KEY ?? null;

  // Reported at most once per action even though `request()` may call it from
  // any of thousands of concurrent calls — the first rejection is the whole
  // signal, and the rest would be a write storm at the worst possible moment.
  let reported = false;
  const onOidcRejected = async (status: number) => {
    if (reported) return;
    reported = true;
    await ctx.runMutation(internal.skillsAuth.recordOidcRejected, { status });
  };

  if (!isTokenUsable(cached)) {
    // Logged once per action rather than per request, so a broken relay is
    // visible in the Convex logs without drowning them.
    console.warn(
      cached
        ? "skills.sh auth: cached OIDC token expired; falling back to API key"
        : "skills.sh auth: no cached OIDC token; falling back to API key",
    );
    return { oidcToken: null, apiKey, onOidcRejected };
  }
  return { oidcToken: cached!.token, apiKey, onOidcRejected };
}

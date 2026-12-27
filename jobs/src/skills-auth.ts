import {
  fetchRelayToken,
  isTokenUsable,
  type RelayToken,
} from "../../convex/lib/relayToken";
import type { SkillsAuth } from "../../convex/lib/skillsApi";
import type { Env } from "./env";

/** After a failure, how long the key is used before the token is tried again. Without
 *  this a broken relay would be asked, and waited for, by every step. */
const RETRY_AFTER_MS = 10 * 60 * 1000;

// Kept in memory only. A token lasts about two hours, and a Worker that starts over
// just asks for a new one, so there is no need to store a credential.
let token: RelayToken | null = null;
let useKeyUntil = 0;

/**
 * How to sign in to skills.sh. The port of `loadSkillsAuth` (convex/lib/skillsAuth.ts,
 * which has the why): a token from our relay on Vercel, and the old API key when that
 * fails. Call it once a step, and pass the result to every request.
 */
export async function skillsAuth(env: Env): Promise<SkillsAuth> {
  if (!isTokenUsable(token)) {
    token = null;
    if (Date.now() >= useKeyUntil) {
      try {
        token = await fetchRelayToken();
      } catch (e) {
        useKeyUntil = Date.now() + RETRY_AFTER_MS;
        console.warn("No skills.sh token, so the API key is used", e);
      }
    }
  }
  return {
    oidcToken: token?.token ?? null,
    apiKey: env.SKILLS_SH_API_KEY,
    // `request` then uses the key for the rest of the step, and logs it.
    onOidcRejected: async () => {
      token = null;
      useKeyUntil = Date.now() + RETRY_AFTER_MS;
    },
  };
}

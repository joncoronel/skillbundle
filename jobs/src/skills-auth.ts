import {
  fetchRelayToken,
  isTokenUsable,
  type RelayToken,
} from "../../convex/lib/relayToken";
import type { SkillsAuth } from "../../convex/lib/skillsApi";
import type { Env } from "./env";

/** How long before it expires a token is replaced. The old one is still good for a while
 *  then, so the relay can fail a few times before the key is needed. */
const REPLACE_BEFORE_MS = 60 * 60 * 1000;
/** How long before the relay is asked again. Without this every step would ask, and wait
 *  for, a relay that is broken or hands out tokens with little time left. */
const ASK_EVERY_MS = 10 * 60 * 1000;

// Kept in memory only. A token lasts about two hours, and a Worker that starts over
// just asks for a new one, so there is no need to store a credential.
let token: RelayToken | null = null;
let nextTry = 0;

/**
 * How to sign in to skills.sh. The port of `loadSkillsAuth` (convex/lib/skillsAuth.ts,
 * which has the why): a token from our relay on Vercel, and the old API key when that
 * fails. Call it once a step, and pass the result to every request.
 */
export async function skillsAuth(env: Env): Promise<SkillsAuth> {
  const now = Date.now();
  if ((!token || token.expiresAt - REPLACE_BEFORE_MS < now) && now >= nextTry) {
    try {
      token = await fetchRelayToken();
    } catch (e) {
      const using = isTokenUsable(token) ? "the old one" : "the API key";
      console.warn(`No new skills.sh token, so ${using} is used`, e);
    }
    // Not before the answer: a step that starts meanwhile would use the key.
    nextTry = Date.now() + ASK_EVERY_MS;
  }
  return {
    oidcToken: isTokenUsable(token) ? token!.token : null,
    apiKey: env.SKILLS_SH_API_KEY,
    // `request` then uses the key for the rest of the step, and logs it.
    onOidcRejected: async () => {
      token = null;
      nextTry = Date.now() + ASK_EVERY_MS;
    },
  };
}

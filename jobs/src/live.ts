import {
  revalidateSiteTag,
  revalidateSkillPages,
} from "../../convex/lib/revalidate";
import { SITE_TAGS } from "../../src/lib/cache-tags";
import type { Env } from "./env";

/**
 * Whether this Worker may touch what visitors see: the search index and the site's
 * cached pages. Off until the switch from Convex (plans/012-move-off-convex.md),
 * because Convex does both until then.
 */
export const isLive = (env: Env) => env.LIVE_EFFECTS === "on";

/** Has the site rebuild its home and listing pages. Best effort: a failure is
 *  logged, and the pages expire by themselves. */
export async function clearListings(env: Env): Promise<void> {
  if (!isLive(env)) return;
  for (const tag of SITE_TAGS) await revalidateSiteTag(tag);
}

/** The site clears 100 pages a call, and Cloudflare allows 25 calls at once and 5
 *  more a minute. 8 x 2 calls every 10 minutes leaves room for `clearListings`. */
export const PAGES_PER_REQUEST = 200;
export const MAX_REQUESTS = 8;

/**
 * Sends the skill pages that changed (queue-pages.ts) to the site. A page leaves
 * the queue only when the site accepted it, and only if it didn't change again
 * meanwhile. The port of convex/pageRevalidation.ts.
 */
export async function clearQueuedPages(
  env: Env,
): Promise<{ cleared: number; failed: boolean }> {
  if (!isLive(env)) {
    // The live site's pages come from Convex, which clears them. Kept, they would
    // all be sent at once after the switch.
    await env.DB.prepare("DELETE FROM pending_purges").run();
    return { cleared: 0, failed: false };
  }
  let cleared = 0;
  for (let i = 0; i < MAX_REQUESTS; i++) {
    const { results: rows } = await env.DB.prepare(
      "SELECT tag, queued_at FROM pending_purges ORDER BY queued_at LIMIT ?1",
    )
      .bind(PAGES_PER_REQUEST)
      .all<{ tag: string; queued_at: number }>();
    if (rows.length === 0) break;
    const outcome = await revalidateSkillPages(rows.map((r) => r.tag));
    // "disabled" is a missing address or secret. Live, that is a mistake.
    if (outcome !== "sent") return { cleared, failed: true };
    await env.DB.prepare(
      `DELETE FROM pending_purges WHERE (tag, queued_at) IN (
         SELECT value ->> 'tag', value ->> 'queued_at' FROM json_each(?1))`,
    )
      .bind(JSON.stringify(rows))
      .run();
    cleared += rows.length;
    if (rows.length < PAGES_PER_REQUEST) break;
  }
  return { cleared, failed: false };
}

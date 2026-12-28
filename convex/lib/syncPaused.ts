import { ConvexError } from "convex/values";

/**
 * SYNC_PAUSED is set while the live site runs on Cloudflare's database and this
 * deployment is only kept as the way back (plans/012-move-off-convex.md). A change made
 * here wouldn't reach the site, and a search update would replace live search with this
 * deployment's old catalog. So both refuse.
 */
export const isSyncPaused = () => process.env.SYNC_PAUSED === "true";

export function assertNotPaused(): void {
  if (isSyncPaused()) {
    throw new ConvexError(
      "The live site no longer uses this database, so changes here are turned off.",
    );
  }
}

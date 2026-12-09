import { createServerFn } from "@tanstack/react-start";
import { setResponseHeaders } from "@tanstack/react-start/server";
import { uncachedPageHeaders } from "./cache-headers";
import { preloadQuery, preloadedQueryResult } from "@/lib/convex-server";
import { api } from "@/convex/_generated/api";

/**
 * A bundle page's server data (app/(main)/bundle/[id]/page.tsx on Next).
 *
 * Read WITHOUT the visitor's sign-in (the Start app never reads a session on
 * the server), so it is what a signed-out visitor may see: a public bundle,
 * or null for a private or missing one. The page tells those apart in the
 * browser, where Convex has the Clerk token (see the route). Next read it
 * with the token and rendered uncached instead.
 *
 * Never cached (`uncachedPageHeaders`): making a bundle private or deleting
 * it must take effect on the next visit.
 */
export const getBundlePage = createServerFn({ method: "GET" })
  .validator((urlId: string) => {
    if (typeof urlId !== "string") throw new Error("invalid input");
    return urlId;
  })
  .handler(async ({ data: urlId }) => {
    setResponseHeaders(new Headers(uncachedPageHeaders()));
    // Not a shape a bundle id can have: the same "not found" a missing one
    // gets, rather than an error page.
    if (!/^[\w-]{1,64}$/.test(urlId)) return { meta: null };
    const [preloadedBundle, preloadedChanges] = await Promise.all([
      preloadQuery(api.bundles.getByUrlId, { urlId }),
      preloadQuery(api.skillVersions.listChangesForBundle, { urlId }),
    ]);
    const bundle = preloadedQueryResult(preloadedBundle);
    // Null when the server can't see the bundle; the page asks again from
    // the browser then, so the preloads would go unused.
    if (!bundle) return { meta: null };
    return {
      preloadedBundle,
      preloadedChanges,
      // For <head>.
      meta: {
        name: bundle.name,
        description: bundle.description,
        skills: bundle.skills.length,
        creatorName: bundle.creatorName,
        isPublic: bundle.isPublic,
        version: bundle.updatedAt ?? bundle.createdAt,
      },
    };
  });

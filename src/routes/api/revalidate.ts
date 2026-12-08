import { createFileRoute } from "@tanstack/react-router";
import { cache } from "cloudflare:workers";
import { secretsMatch } from "@/lib/shared-secret";
import { isSkillPageTag, SITE_TAGS } from "@/lib/cache-tags";

// app/api/revalidate/route.ts on Workers: same request contract, so the
// Convex drain (convex/lib/pageRevalidation.ts) needs no change beyond the
// URL. Instead of clearing Next's cache it purges Workers Cache by tag.
//
// Purges are rate limited at the Free tier on every plan: 5 requests a
// minute, burst 25, at most 100 tags each. The drain sends up to 200 tags
// every 10 minutes, so this splits them into calls of 100.

const ALLOWED_TAGS = new Set<string>(SITE_TAGS);
const MAX_SKILL_TAGS = 500;
const TAGS_PER_PURGE = 100;

type PurgeResult = {
  success: boolean;
  errors?: { code: number; message: string }[];
};

export const Route = createFileRoute("/api/revalidate")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const expected = process.env.REVALIDATE_SECRET;
        const provided = request.headers.get("x-revalidate-secret");
        if (!expected || !provided || !secretsMatch(provided, expected)) {
          return Response.json({ error: "unauthorized" }, { status: 401 });
        }

        let tag: unknown;
        let tags: unknown;
        try {
          ({ tag, tags } = await request.json());
        } catch {
          return Response.json({ error: "invalid_body" }, { status: 400 });
        }

        let toPurge: string[];
        if (tags !== undefined) {
          if (
            !Array.isArray(tags) ||
            tags.length === 0 ||
            tags.length > MAX_SKILL_TAGS ||
            !tags.every((t) => typeof t === "string" && isSkillPageTag(t))
          ) {
            return Response.json({ error: "invalid_tags" }, { status: 400 });
          }
          toPurge = tags as string[];
        } else if (typeof tag === "string" && ALLOWED_TAGS.has(tag)) {
          toPurge = [tag];
        } else {
          return Response.json({ error: "invalid_tag" }, { status: 400 });
        }

        for (let i = 0; i < toPurge.length; i += TAGS_PER_PURGE) {
          const batch = toPurge.slice(i, i + TAGS_PER_PURGE);
          const result = (await (
            cache as unknown as {
              purge(opts: { tags: string[] }): Promise<PurgeResult>;
            }
          ).purge({ tags: batch })) as PurgeResult;
          if (!result.success) {
            // Any non-2xx makes the drain keep the batch queued and retry it
            // (convex/lib/revalidate.ts).
            return Response.json(
              { error: "purge_failed", errors: result.errors, purged: i },
              { status: 503 },
            );
          }
        }
        return Response.json({ revalidated: true, count: toPurge.length });
      },
    },
  },
});

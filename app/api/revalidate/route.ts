import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { secretsMatch } from "@/lib/shared-secret";
import { isSkillPageTag, SITE_TAGS } from "@/lib/cache-tags";

// On-demand cache invalidation for the home page, listing pages and skill
// pages. Convex POSTs here after it writes new data, so the next request
// rebuilds the `'use cache'` entry from fresh data instead of serving a stale
// (or empty) one. Gated by a shared secret, and only allowlisted tags (the
// shared ones, or well-formed skill page tags) can be revalidated. Not a
// Clerk-private route, so the secret is the only gate (see proxy.ts).
//
// Derived from lib/cache-tags.ts rather than restated, so the allowlist and the
// `cacheTag(...)` call sites cannot drift apart. What each tag means is
// documented there and in lib/skill-cache.ts. tests/revalidate-route.test.ts
// covers the runtime half.
const ALLOWED_TAGS = new Set<string>(SITE_TAGS);

// Skill page tags arrive in batches from the Convex queue
// (convex/pageRevalidation.ts), which sends 200 at a time.
const MAX_SKILL_TAGS = 500;

export async function POST(request: Request) {
  const expected = process.env.REVALIDATE_SECRET;
  const provided = request.headers.get("x-revalidate-secret");
  if (!expected || !provided || !secretsMatch(provided, expected)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let tag: unknown;
  let tags: unknown;
  try {
    ({ tag, tags } = await request.json());
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  // `{ tags: [...] }`: one skill page per tag (`skillPageTag`). Validated as a
  // whole before any is cleared, so a bad batch changes nothing and the queue
  // keeps it.
  if (tags !== undefined) {
    if (
      !Array.isArray(tags) ||
      tags.length === 0 ||
      tags.length > MAX_SKILL_TAGS ||
      !tags.every((t) => typeof t === "string" && isSkillPageTag(t))
    ) {
      return NextResponse.json({ error: "invalid_tags" }, { status: 400 });
    }
    // `{ expire: 0 }` for the same reason as below, and one more: a page
    // visited before its skill existed cached a 404, and "max" would serve
    // that 404 once more after the skill was added.
    for (const t of tags as string[]) revalidateTag(t, { expire: 0 });
    return NextResponse.json({ revalidated: true, count: tags.length });
  }

  if (typeof tag !== "string" || !ALLOWED_TAGS.has(tag)) {
    return NextResponse.json({ error: "invalid_tag" }, { status: 400 });
  }

  // { expire: 0 } expires the tag immediately, so the next home-page visit
  // refetches fresh — rather than "max"'s stale-while-revalidate, which would
  // serve the first post-sync visitor the old snapshot. This is Next 16's
  // documented pattern for external webhooks (our Convex cron) that need
  // immediate expiration, and it keeps Popular's cached page 1 aligned with
  // the live paginated pages 2+.
  //
  // Do NOT "modernise" this to `updateTag`, and do not drop the second
  // argument. Verified against the 16.3 docs:
  //   - The signature is `revalidateTag(tag, profile: string | { expire })`.
  //     The two-argument form used here is current. What's deprecated is the
  //     ONE-argument `revalidateTag(tag)`.
  //   - `updateTag` is Server-Actions-only and throws anywhere else, so it is
  //     not available to a Route Handler at all. `{ expire: 0 }` is the
  //     Route-Handler-legal way to get updateTag's immediate-expiry semantics.
  revalidateTag(tag, { expire: 0 });
  return NextResponse.json({ revalidated: true, tag });
}

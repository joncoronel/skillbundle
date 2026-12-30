import handler from "@tanstack/react-start/server-entry";
import { OLD_SKILL_TABS } from "@/lib/skill-urls";
import { ADMIN_API, handleAdmin } from "./server/admin/api";
import type { SyncRuns } from "./server/d1/admin";
import type { Database } from "./server/d1/database";

// The Worker's entry: TanStack Start's handler, plus nine things.
//
// 1. `X-Worker-Version` is the deployed version's ID (the CF_VERSION_METADATA
//    binding in cloudflare.config.ts). Workers Cache stores it with each cached
//    response, so a cache HIT shows which version built that page. That is
//    how stale copies are told from fresh ones.
//
// 2. A request for a missing build file gets a plain, never-cached 404.
//    Static files are served before the Worker runs, so an `/assets/` request
//    only reaches it when the file isn't there, which happens during a
//    deploy's switchover (new HTML, asking for new files, answered by a
//    version that doesn't have them yet). Left to the app, the router read
//    `/assets/<chunk>.js` as an org/repo page, rendered its 404 and cached it
//    for a day under the listing policy, so the file stayed "missing" for
//    everyone long after it existed (seen Dec 8 2026). No-store lets the next
//    request find it.
//
// 3. Nothing is cached unless our code says so. Workers Cache stores a 200
//    that has no cache headers for 2 hours by default ("Omitting
//    Cache-Control is not the same as opting out of the cache", Cloudflare's
//    Workers Cache configuration docs), and a server function that throws
//    answers 200 with the error in its body. So a response without
//    `Cloudflare-CDN-Cache-Control` gets `no-store` for the edge. The
//    browser's Cache-Control is left alone.
//
// 4. A 5xx is never cached. A failed render keeps the route's own cache
//    headers (a listing's "a day", say), and Workers Cache would store it:
//    it refuses only 206 and 520-526 regardless of headers, and Cloudflare's
//    docs say to send `no-store` to keep a response out.
//
// 5. Nothing here depends on the host a request came in on. The Worker answers on
//    more than one domain, and Workers Cache keeps one copy of a page for all of
//    them ("The cache key does not include the host", Cloudflare's Workers Cache
//    docs). Until Dec 30 2026 the other domains got `X-Robots-Tag: noindex`, and a
//    page first opened on one of them told Google to drop it from the site itself.
//    What names the real address is each page's canonical tag. Redirects are
//    relative for the same reason.
//
// 6. The pages that went away with accounts (Dec 2026) redirect home. Without
//    this, `/pricing` would match the `/$org` route and look for a GitHub org
//    of that name.
//
// 7. The admin's calls (`/dev/api/`) are answered here, before the app, so that one
//    check covers all of them (src/server/admin/api.ts).
//
// 8. A skill was five pages until Dec 2026 (`/history`, `/stats`, `/security`,
//    `/copies`). Those addresses redirect to that part of the one page.
//
// 9. Every answer carries SECURITY_HEADERS.

type Env = {
  CF_VERSION_METADATA?: { id: string };
  DB?: Database;
  DAILY_SYNC?: SyncRuns;
  ADD_REQUESTED?: SyncRuns;
  ACCESS_TEAM?: string;
  ACCESS_AUDIENCE?: string;
};

/** `/pricing`-style pages: only the exact address, since `/pricing/<repo>` could be
 *  a real GitHub org's page. */
const REMOVED_PAGES = new Set([
  "/dashboard",
  "/pricing",
  "/settings",
  "/sign-in",
  "/sign-up",
]);
/** Removed with everything under them. */
const REMOVED_SECTIONS = ["/bundle/", "/sign-in/", "/sign-up/"];

function isRemovedPage(path: string): boolean {
  return (
    REMOVED_PAGES.has(path.replace(/\/$/, "")) ||
    REMOVED_SECTIONS.some((section) => path.startsWith(section))
  );
}

/** A skill page's old tabs, each now a part of the one page. A skill can itself be
 *  called `security`, so only a fourth segment counts. */
const OLD_SKILL_TAB = new RegExp(
  `^(/[^/]+/[^/]+/[^/]+)/(${OLD_SKILL_TABS.join("|")})/?$`,
);

/** What a browser may do with our pages. Files in public/ and /assets/ don't come through
 *  here; public/_headers has theirs. No Content-Security-Policy for scripts: it needs a
 *  new nonce for each visitor, and a page is cached for everyone (TODO.md). */
const SECURITY_HEADERS = {
  "Strict-Transport-Security": "max-age=63072000",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  // What the site never uses. The clipboard isn't here: the copy buttons need it.
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  // Nobody may show the site in a frame, so nobody can trick a click out of /dev.
  "Content-Security-Policy": "frame-ancestors 'none'",
};

const entry = {
  async fetch(request: Request, env: Env, ctx: unknown) {
    const response = await answer(request, env, ctx);
    // A Response's headers can be immutable; copy it to set them.
    const out = new Response(response.body, response);
    for (const [name, value] of Object.entries(SECURITY_HEADERS))
      out.headers.set(name, value);
    return out;
  },
};

export default entry;

async function answer(
  request: Request,
  env: Env,
  ctx: unknown,
): Promise<Response> {
  const version = env.CF_VERSION_METADATA?.id;

  const { pathname: path } = new URL(request.url);
  if (isRemovedPage(path)) {
    return new Response(null, {
      status: 301,
      headers: {
        Location: "/",
        "Cache-Control": "public, max-age=86400",
        ...(version ? { "X-Worker-Version": version } : {}),
      },
    });
  }

  const oldTab = path.match(OLD_SKILL_TAB);
  if (oldTab) {
    return new Response(null, {
      status: 301,
      headers: {
        Location: `${oldTab[1]}#${oldTab[2]}`,
        "Cache-Control": "public, max-age=86400",
        ...(version ? { "X-Worker-Version": version } : {}),
      },
    });
  }

  if (path.startsWith(ADMIN_API)) {
    return handleAdmin(request, {
      access: {
        team: env.ACCESS_TEAM ?? "",
        audience: env.ACCESS_AUDIENCE ?? "",
      },
      db: env.DB,
      sync: env.DAILY_SYNC,
      adding: env.ADD_REQUESTED,
      isLocal: import.meta.env.DEV,
    });
  }

  // asset-manifest.json too: it's a build file (scripts/keep-previous-
  // assets.mjs), and the first deploy's fetch of it finds none.
  if (path.startsWith("/assets/") || path === "/asset-manifest.json") {
    return new Response("Not found", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        ...(version ? { "X-Worker-Version": version } : {}),
      },
    });
  }

  const response = await (
    handler.fetch as (r: Request, e: Env, c: unknown) => Promise<Response>
  )(request, env, ctx);
  // A Response's headers can be immutable; copy it to set them.
  const out = new Response(response.body, response);
  if (version) out.headers.set("X-Worker-Version", version);
  if (!out.headers.has("Cloudflare-CDN-Cache-Control")) {
    out.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
    out.headers.set("X-Cache-Policy", "none");
  }
  if (out.status >= 500) {
    out.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
    out.headers.set("Cache-Control", "no-store");
    out.headers.set("X-Cache-Policy", "none");
    out.headers.delete("Cache-Tag");
  }
  return out;
}

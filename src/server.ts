import handler from "@tanstack/react-start/server-entry";

// The Worker's entry: TanStack Start's handler, plus two things.
//
// 1. `X-Worker-Version` is the deployed version's ID (the CF_VERSION_METADATA
//    binding in wrangler.jsonc). Workers Cache stores it with each cached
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

type Env = { CF_VERSION_METADATA?: { id: string } };

const entry = {
  async fetch(request: Request, env: Env, ctx: unknown) {
    const version = env.CF_VERSION_METADATA?.id;

    // asset-manifest.json too: it's a build file (scripts/keep-previous-
    // assets.mjs), and the first deploy's fetch of it finds none.
    const path = new URL(request.url).pathname;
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
    if (!version) return response;
    // A Response's headers can be immutable; copy it to set one.
    const out = new Response(response.body, response);
    out.headers.set("X-Worker-Version", version);
    return out;
  },
};

export default entry;

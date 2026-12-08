import handler from "@tanstack/react-start/server-entry";

// The Worker's entry: TanStack Start's handler, plus one header.
//
// `X-Worker-Version` is the deployed version's ID (the CF_VERSION_METADATA
// binding in wrangler.jsonc). Workers Cache stores it with each cached
// response, so a cache HIT shows which version built that page. That is how
// we tell a stale copy from before a deploy from a fresh one, without trusting
// the docs' account of how versions and the cache interact.

type Env = { CF_VERSION_METADATA?: { id: string } };

export default {
  async fetch(request: Request, env: Env, ctx: unknown) {
    const response = await (
      handler.fetch as (r: Request, e: Env, c: unknown) => Promise<Response>
    )(request, env, ctx);
    const version = env.CF_VERSION_METADATA?.id;
    if (!version) return response;
    // A Response's headers can be immutable; copy it to set one.
    const out = new Response(response.body, response);
    out.headers.set("X-Worker-Version", version);
    return out;
  },
};

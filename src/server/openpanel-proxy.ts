/**
 * The OpenPanel beacon proxy, same-origin so ad blockers don't eat the
 * numbers. OpenPanel's Next.js SDK ships it as `createRouteHandler` (in
 * `@openpanel/nextjs/server`), which needs `next/server`. For other
 * frameworks OpenPanel's docs say to write the
 * endpoint yourself ("Implementing Proxying for Any Framework",
 * openpanel.dev/docs/adblockers), with a Hono example that "mimics the logic
 * used in our Next.js SDK". This is that logic (from @openpanel/nextjs
 * 1.5.1's dist/server.js), which also covers `/track/device-id`.
 *
 * The point is the header ALLOWLIST: only these reach the vendor, never the
 * browser's cookies. Same-origin means the browser attaches this site's
 * cookies, and on /dev that includes the admin's Cloudflare Access token. Don't
 * swap this for a proxy that strips known-bad headers: a denylist leaks
 * whatever nobody thought of. The visitor's IP is forwarded deliberately:
 * without it the vendor sees only the Worker and geo is wrong for everyone.
 *
 * One difference: the visitor IP comes only from `CF-Connecting-IP`. On
 * Workers, `X-Forwarded-For` is whatever the visitor sent, and the vendor
 * handler would fall back to it.
 */
const API = "https://api.openpanel.dev";
const NO_STORE = { "Cache-Control": "no-store" };

export async function proxyOpenPanel(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  const at = path.indexOf("/track");
  if (at === -1) {
    return Response.json(
      { error: "Not found" },
      { status: 404, headers: NO_STORE },
    );
  }

  const headers = new Headers({
    "Content-Type": "application/json",
    "openpanel-client-id": request.headers.get("openpanel-client-id") ?? "",
    origin: request.headers.get("origin") ?? new URL(request.url).origin,
    "User-Agent": request.headers.get("user-agent") ?? "",
  });
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) headers.set("openpanel-client-ip", ip);

  try {
    const upstream = await fetch(`${API}${path.slice(at)}`, {
      method: request.method,
      headers,
      body:
        request.method === "POST"
          ? JSON.stringify(await request.json())
          : undefined,
    });
    const isJson = upstream.headers
      .get("content-type")
      ?.includes("application/json");
    return Response.json(
      isJson ? await upstream.json() : await upstream.text(),
      {
        status: upstream.status,
        headers: NO_STORE,
      },
    );
  } catch (e) {
    return Response.json(
      {
        error: "Failed to proxy request",
        message: e instanceof Error ? e.message : String(e),
      },
      { status: 500, headers: NO_STORE },
    );
  }
}

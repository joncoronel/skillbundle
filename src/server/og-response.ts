/**
 * Serves an OG image from lib/og/ (the Next app's opengraph-image files and
 * the bundle og route all call into it).
 *
 * Renders the whole PNG before answering. The ImageResponse body is a stream
 * that renders as it's read, so a failed render would otherwise send a 200
 * with a broken body, and Workers Cache might keep it.
 *
 * Lifetimes are Next's, moved to the header Workers Cache reads. lib/og/
 * states them as `s-maxage` (OG_CACHE in lib/og/templates.tsx): a day for
 * cards that read Convex, a year for the skill card, which reads nothing.
 * Never `s-maxage` here, which turns stale-while-revalidate off on Workers
 * (src/server/cache-headers.ts). Section cards state none: on Next they were
 * built once per deploy, so they get a week, and a deploy starts the cache
 * empty anyway.
 */
export async function ogResponse(
  build: () => Response | Promise<Response>,
): Promise<Response> {
  const image = await build();
  const png = await image.arrayBuffer();
  const sMaxAge = /s-maxage=(\d+)/.exec(
    image.headers.get("Cache-Control") ?? "",
  )?.[1];
  const seconds = sMaxAge ? Number(sMaxAge) : 604800;
  return new Response(png, {
    status: image.status,
    headers: {
      "Content-Type": "image/png",
      "Cloudflare-CDN-Cache-Control": `public, max-age=${seconds}, stale-while-revalidate=${seconds}`,
      "Cache-Control": "public, max-age=0, must-revalidate",
      "X-Cache-Policy":
        sMaxAge === "31536000" ? "year" : sMaxAge ? "day" : "static",
    },
  });
}

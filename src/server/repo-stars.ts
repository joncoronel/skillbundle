import { createServerFn } from "@tanstack/react-start";
import { setResponseHeaders } from "@tanstack/react-start/server";

/**
 * A repo's GitHub star count, as its own cached call rather than part of the
 * skill page.
 *
 * Why separate: Workers Cache stores the whole page response, so anything
 * fetched while rendering it lives as long as the page (a week). A failed
 * GitHub call (the 60/hour unauthenticated limit, which Cloudflare's shared
 * IPs hit at once, or a 5xx) would hide the stars for a week. On Next,
 * `loadStars` in components/skill-detail-page.tsx gave each outcome its own
 * lifetime. This does the same with response headers:
 *
 *   no repo  — a well-known source never has one: 30 days.
 *   a count  — fresh a week, served stale up to 30 days while it refreshes.
 *   failure  — one hour, the GitHub rate-limit window.
 *
 * Keyed by source, so every skill in a repo shares one entry. The browser
 * calls this after the page loads, so it is never in the cached HTML.
 */
export const getRepoStars = createServerFn({ method: "GET" })
  .validator((source: string) => {
    // A public endpoint, so it checks its own input rather than trusting the
    // route: either a well-known domain (no slash) or exactly `owner/repo`
    // with GitHub's name charset and no dot segments, which would otherwise
    // walk the API path (encodeURIComponent leaves `..` alone).
    if (typeof source !== "string" || source.length > 200)
      throw new Error("invalid input");
    const parts = source.split("/");
    const ok =
      parts.length === 1 ||
      (parts.length === 2 &&
        parts.every(
          (p) => /^[A-Za-z0-9._-]+$/.test(p) && p !== "." && p !== "..",
        ));
    if (!ok) throw new Error("invalid input");
    return source;
  })
  .handler(async ({ data: source }) => {
    const { stars, maxAge, swr } = await fetchStars(source);
    setResponseHeaders(
      new Headers({
        "Cloudflare-CDN-Cache-Control": `public, max-age=${maxAge}${
          swr ? `, stale-while-revalidate=${swr}` : ""
        }`,
        // The browser's own copy. A count can sit there a day. Anything else
        // only a minute: a browser holding a failed answer would keep hiding
        // the stars after the edge had a good one (seen on the first deploy,
        // when the GitHub token was added).
        "Cache-Control": `public, max-age=${stars === null ? 60 : 24 * HOUR}`,
      }),
    );
    return stars;
  });

const HOUR = 3600;
const WEEK = 7 * 24 * HOUR;
const MONTH = 30 * 24 * HOUR;

async function fetchStars(
  source: string,
): Promise<{ stars: number | null; maxAge: number; swr?: number }> {
  if (!source.includes("/")) return { stars: null, maxAge: MONTH };
  const failed = { stars: null, maxAge: HOUR };
  try {
    // Dot segments were rejected by the validator above.
    const path = source.split("/").map(encodeURIComponent).join("/");
    const res = await fetch(`https://api.github.com/repos/${path}`, {
      headers: {
        Accept: "application/vnd.github+json",
        // GitHub rejects requests without one; Next's fetch sent its own.
        "User-Agent": "skillbundle",
        ...(process.env.GITHUB_TOKEN
          ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
          : {}),
      },
    });
    if (!res.ok) return failed;
    const data = (await res.json()) as { stargazers_count?: unknown };
    return typeof data.stargazers_count === "number"
      ? { stars: data.stargazers_count, maxAge: WEEK, swr: MONTH - WEEK }
      : failed;
  } catch {
    return failed;
  }
}

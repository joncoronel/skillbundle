import "@tanstack/react-start/server-only";

/**
 * GitHub star count for the repo behind a skill, for the skill page.
 *
 * Cached per REPO in the Workers Cache API (`caches.default`): a day for a
 * count, 15 minutes for a failure. Without it every page render asked GitHub,
 * and many skills share a repo, so a crawler walking a repo's skills and their
 * tabs asked for the same count hundreds of times: ~107,000 calls on Dec 11
 * 2026, 5,600 of them for one repo, against GitHub's 5,000-an-hour
 * authenticated limit. A refused call makes its page cache for an hour instead
 * of a week (see cache-headers.ts), so going over the limit also multiplied
 * page renders. Caching the failure keeps a rate-limited spell from turning
 * into one call per render.
 *
 * The Cache API is per Cloudflare location, and does nothing on workers.dev
 * (staging), so staging still calls GitHub every time.
 *
 * `null` means no repo (a well-known source, or one GitHub says is gone),
 * which is permanent; `"failed"` means GitHub didn't answer (rate limit,
 * 5xx, network). Dot segments, which encodeURIComponent would leave alone,
 * are rejected here so the request can't climb out of `/repos/`. Set GITHUB_TOKEN to
 * lift GitHub's 60/hr unauthenticated limit to 5000/hr.
 */
export async function loadStars(
  source: string,
): Promise<number | null | "failed"> {
  const segments = source.split("/");
  if (segments.length !== 2) return null;
  // Checked here too, not only by the caller: the request carries the token.
  if (segments.some((s) => !s || s === "." || s === "..")) return null;
  const path = segments.map(encodeURIComponent).join("/");

  // Any URL works as a Cache API key; it is never fetched.
  const key = new Request(`https://skillbundle.dev/__stars/${path}`);
  const cache =
    typeof caches !== "undefined" && "default" in caches
      ? caches.default
      : undefined;
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) {
    // An unreadable entry (a bad body, or a shape from an older deploy) is a
    // miss, not an error for the whole page.
    const cached = await hit.json().catch(() => undefined);
    const stars = (cached as { stars?: unknown } | undefined)?.stars;
    if (typeof stars === "number" || stars === null || stars === "failed")
      return stars;
  }

  const stars = await fetchStars(path);
  await cache
    ?.put(
      key,
      Response.json(
        { stars },
        {
          headers: {
            "Cache-Control": `public, max-age=${stars === "failed" ? 900 : 86400}`,
          },
        },
      ),
    )
    .catch(() => {});
  return stars;
}

/** `null` for a repo GitHub says is gone (404: deleted, renamed or made
 *  private), which is permanent, so it caches a day like a count. */
async function fetchStars(path: string): Promise<number | null | "failed"> {
  try {
    const res = await fetch(`https://api.github.com/repos/${path}`, {
      headers: {
        Accept: "application/vnd.github+json",
        // GitHub rejects requests without one.
        "User-Agent": "skillbundle",
        ...(process.env.GITHUB_TOKEN
          ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
          : {}),
      },
    });
    if (res.status === 404) return null;
    if (!res.ok) return "failed";
    const data = (await res.json()) as { stargazers_count?: unknown };
    return typeof data.stargazers_count === "number"
      ? data.stargazers_count
      : "failed";
  } catch {
    return "failed";
  }
}

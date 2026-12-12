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
 * `null` means no repo (a well-known source), which is permanent; `"failed"`
 * means GitHub didn't answer (rate limit, 5xx, network). `isSafeSkillRef`
 * rejects dot segments before this runs, which encodeURIComponent would leave
 * alone, so the request can't climb out of `/repos/`. Set GITHUB_TOKEN to
 * lift GitHub's 60/hr unauthenticated limit to 5000/hr.
 */
export async function loadStars(
  source: string,
): Promise<number | null | "failed"> {
  if (!source.includes("/")) return null;
  const path = source.split("/").map(encodeURIComponent).join("/");

  // Any URL works as a Cache API key; it is never fetched.
  const key = new Request(`https://skillbundle.dev/__stars/${path}`);
  const cache =
    typeof caches !== "undefined" && "default" in caches
      ? caches.default
      : undefined;
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) {
    const cached = (await hit.json()) as { stars: number | "failed" };
    return cached.stars;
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

async function fetchStars(path: string): Promise<number | "failed"> {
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
    if (!res.ok) return "failed";
    const data = (await res.json()) as { stargazers_count?: unknown };
    return typeof data.stargazers_count === "number"
      ? data.stargazers_count
      : "failed";
  } catch {
    return "failed";
  }
}

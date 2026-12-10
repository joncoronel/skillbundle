/**
 * Ping the site (the Worker's /api/revalidate, src/routes/api/revalidate.ts)
 * to purge one of its Workers Cache tags, so the next request rebuilds from
 * fresh Convex data instead of serving the cached page. Drives every
 * allowlisted tag, not just the home rails — the tag
 * vocabulary lives in src/lib/cache-tags.ts, which both this file and the route
 * derive from.
 *
 *   "home-popular"
 *       The home page's popular rail. Pinged by the sync cron.
 *   "skill-sync"
 *       The listing pages: org, repo, `/site/` and `/official` pages and the
 *       well-known index, which show install counts and filter on
 *       `isDelisted` and the curated rollup. syncSkills rewrites the whole
 *       leaderboard daily, so this churns every morning by design.
 *
 * Skill pages are NOT cleared from here. Each carries its own tag and is
 * queued by whichever mutation changed it (convex/lib/pageRevalidation.ts),
 * then sent in batches by convex/pageRevalidation.ts via
 * `revalidateSkillPages` below. Until Dec 2026 a catalog-wide "skill-content"
 * tag did that job, and clearing it rebuilt all ~103k skill pages at once.
 *
 * No-ops unless both env vars are set. Production points at the live site:
 *   npx convex env set SITE_REVALIDATE_URL https://skillbundle.dev/api/revalidate --prod
 *   npx convex env set REVALIDATE_SECRET <secret> --prod
 * (REVALIDATE_SECRET must match the production Worker's secret of that name.)
 * The DEV deployment points at the staging Worker on workers.dev, never at
 * the live site, so dev syncs clear that copy's cache. Its secret matches
 * that Worker's.
 *
 * `revalidateSiteTag` is best-effort: a failed ping is logged, not thrown,
 * because the sync already succeeded. `revalidateSkillPages` reports the
 * outcome instead, so the queue can keep a failed batch and retry it.
 */
// The tag vocabulary is IMPORTED from the site's code, not mirrored by hand.
// src/lib/cache-tags.ts is dependency-free precisely so this works: /api/revalidate
// derives its allowlist from the same module, so a tag can no longer exist on
// one side and not the other. Relative path, not the `@/` alias — convex/
// typechecks under its own tsconfig, which defines no path aliases.
import type { SiteTag } from "../../src/lib/cache-tags";

export async function revalidateSiteTag(tag: SiteTag): Promise<void> {
  await post({ tag }, tag);
}

/**
 * Clear a batch of skill pages (`skillPageTag` values). Unlike
 * `revalidateSiteTag` the caller needs the outcome: the queue in
 * convex/pageRevalidation.ts deletes its rows only on "sent", so a failed
 * batch is retried on the next drain instead of lost.
 */
export async function revalidateSkillPages(
  tags: string[],
): Promise<"sent" | "failed" | "disabled"> {
  return post({ tags }, `${tags.length} skill page(s)`);
}

async function post(
  body: { tag: string } | { tags: string[] },
  label: string,
): Promise<"sent" | "failed" | "disabled"> {
  const url = process.env.SITE_REVALIDATE_URL;
  const secret = process.env.REVALIDATE_SECRET;
  if (!url || !secret) return "disabled";

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-revalidate-secret": secret,
      },
      body: JSON.stringify(body),
      // A redirect would carry `x-revalidate-secret` to the hop target: the
      // Fetch spec strips only Authorization / Cookie / Proxy-Authorization on
      // cross-origin redirects, not custom headers. Refuse the hop instead of
      // quietly handing the secret to wherever it points.
      //
      // SITE_REVALIDATE_URL must therefore be the canonical host. Verified Aug
      // 2026: the apex answers directly and `www` 308s to it, so the apex form
      // in the setup command above is correct.
      //
      // The refused hop surfaces as a literal 3xx on the Convex runtime
      // (measured), and as an opaque `status: 0` under a spec-exact fetch. The
      // check below takes either.
      redirect: "manual",
      // Fail fast — this is awaited inside the sync action, so a hung site
      // shouldn't pin the action open until Convex's action timeout.
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 0 || (res.status >= 300 && res.status < 400)) {
      console.error(
        `revalidate ${label}: SITE_REVALIDATE_URL (${url}) redirected (${res.status}); point it at the canonical host`,
      );
      return "failed";
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(`revalidate ${label}: ${res.status} ${text.slice(0, 200)}`);
      return "failed";
    }
    return "sent";
  } catch (e) {
    console.error(`revalidate ${label} failed:`, e);
    return "failed";
  }
}

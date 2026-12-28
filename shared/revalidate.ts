import type { SiteTag } from "../src/lib/cache-tags";

/**
 * Asks the site (src/routes/api/revalidate.ts) to drop cached pages by tag, so the
 * next visit rebuilds them. The tags and what each covers are in
 * src/lib/cache-tags.ts. jobs/src/live.ts calls this.
 *
 * Needs SITE_REVALIDATE_URL, the site's address on its canonical host, and
 * REVALIDATE_SECRET, the same value as the site Worker's.
 */

/** Best effort: a failure is logged, and the pages expire by themselves. */
export async function revalidateSiteTag(tag: SiteTag): Promise<void> {
  await post({ tag }, tag);
}

/** Clears a batch of skill pages (`skillPageTag` values). The caller needs the
 *  outcome: a page leaves the queue only on "sent". */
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
      // quietly handing the secret to wherever it points. It shows as a literal 3xx
      // or an opaque `status: 0`, depending on the runtime.
      redirect: "manual",
      // Fail fast, so a hung site doesn't hold up the sync.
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

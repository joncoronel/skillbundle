/** Which publishers to offer for what's typed. The search engine finds names that start
 *  like it, or nearly; this keeps the ones that are probably meant. */

export type PublisherHit = {
  owner: string;
  /** The name with what matched marked (src/lib/search/highlight.tsx). */
  highlight?: string;
  skillCount: number;
  /** Of their most installed skill. */
  topInstalls: number;
  isOfficial: boolean;
};

const SHOWN = 3;
/** Known well enough that a few letters of the name are likely about them. */
const KNOWN = 10_000;
/** And enough for the middle of the name, or a misspelling of it. */
const VERY_KNOWN = 100_000;

const plain = (text: string) =>
  text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** The name in what's typed: "vercel-labs/skills" and "@vercel-labs" are about one. */
export const ownerPart = (text: string) =>
  text.trim().replace(/^@/, "").split("/")[0];

/**
 * "pdf" and "find" are the start of somebody's name too, and nobody typing them means
 * that. So a short start only counts for a publisher people know, and a whole name, or
 * most of one, always does.
 */
export function likelyPublishers(
  text: string,
  found: readonly PublisherHit[],
): PublisherHit[] {
  const typed = plain(ownerPart(text));
  if (typed.length < 2) return [];
  const isWhole = (p: PublisherHit) => plain(p.owner) === typed;
  return found
    .filter((p) => {
      const name = plain(p.owner);
      if (!name.startsWith(typed)) return p.topInstalls >= VERY_KNOWN;
      return typed.length / name.length >= 0.6 || p.topInstalls >= KNOWN;
    })
    .toSorted(
      (a, b) =>
        Number(isWhole(b)) - Number(isWhole(a)) ||
        b.topInstalls - a.topInstalls,
    )
    .slice(0, SHOWN);
}

/** Known enough to go above the skills rather than below them. */
export const isKnown = (p: PublisherHit) => p.topInstalls >= KNOWN;

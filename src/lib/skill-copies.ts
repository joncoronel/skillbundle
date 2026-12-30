// Small pure helpers about a skill's copies and history, for the browser and the server.
// Apart from src/lib/skill-cache.ts because that one is server-only.

/** How many versions a skill's page gets. The page has to know, because at the limit
 *  the oldest one isn't where our record starts. */
export const SKILL_VERSION_LIMIT = 50;

/** Whether there are older versions than a page got. They come newest first. */
export const isHistoryCut = (versions: readonly { isBaseline: boolean }[]) =>
  versions.length >= SKILL_VERSION_LIMIT && !versions.at(-1)!.isBaseline;

/** How many other places publish this content, besides this page. */
export function copyCount(copies: {
  aliases: unknown[];
  forks: unknown[];
}): number {
  return copies.aliases.length + copies.forks.length;
}

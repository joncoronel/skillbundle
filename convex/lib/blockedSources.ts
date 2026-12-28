/**
 * Sources we refuse to list, because they publish malicious or fake skills.
 *
 * Needed as its own list because delisting doesn't stick: a delisted row is
 * relisted the next time any skills.sh feed reports it, and its page stays up
 * with an install command. A blocked source is refused at every way in
 * (`upsertSkillsBatch`, both manual adds) and its pages answer 404.
 *
 * To block a source:
 *   1. Add it here. A GitHub repo goes in OTHER_REPOS as "owner/repo", all
 *      lowercase. A site goes in BLOCKED_HOSTS, which also covers subdomains.
 *   2. Merge it and wait for the site to deploy. Its pages and the selection bar's
 *      check read this list from the site's own code.
 *   3. `pnpm deploy:jobs:production`, then
 *      `cf workflows instances create daily-sync-production --instance-id block-<date>`.
 *      Its first step takes the source's skills down, and its last updates search, a few
 *      hours later at most.
 *   4. When that run has finished, `pnpm purge:production`. The category pages are built
 *      from Typesense and have no cache tag, so only a full purge clears them. In Dec
 *      2026, 18 of them still listed blocked skills until then.
 *
 * Block exact repos, never a naming pattern: this campaign's repos all ended
 * in "-kit", and so do github/spec-kit and dozens of other real ones.
 */
import { ConvexError } from "convex/values";
import { LEADERBOARD_COUP_REPOS, SAME_DAY_COPY_REPOS } from "./blockedRepos";

/** Repos we found ourselves, each with the reason. */
export const OTHER_REPOS: readonly string[] = [
  // An account made on Dec 21 2026, like the campaign's, with repos named after
  // well-known tools. This one is an empty "skills.sh probe".
  "ravilab619/probe-6767a",
];

const BLOCKED_REPOS: ReadonlySet<string> = new Set([
  ...LEADERBOARD_COUP_REPOS,
  ...SAME_DAY_COPY_REPOS,
  ...OTHER_REPOS,
]);

// surge.sh is free anonymous hosting, and skills.sh blocked all of it over the
// same campaign (Vercel's bulletin, Dec 21 2026).
const BLOCKED_HOSTS: readonly string[] = ["surge.sh"];

export function isBlockedSource(source: string): boolean {
  const s = source.toLowerCase();
  if (s.includes("/")) return BLOCKED_REPOS.has(s);
  return BLOCKED_HOSTS.some((host) => s === host || s.endsWith(`.${host}`));
}

/** For the add flows, where a person is waiting for a reason. */
export function assertSourceNotBlocked(source: string): void {
  if (isBlockedSource(source)) {
    throw new ConvexError(
      "This source is blocked because it publishes malicious or fake skills.",
    );
  }
}

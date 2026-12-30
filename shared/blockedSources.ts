/**
 * Sources we refuse to list, because they publish malicious or fake skills, or adult
 * content.
 *
 * Needed as its own list because delisting doesn't stick: a delisted row is
 * relisted the next time any skills.sh feed reports it, and its page stays up
 * with an install command. A blocked source is refused at every way in
 * (jobs/src/upsert-skills.ts) and its pages answer 404.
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
import { LEADERBOARD_COUP_REPOS, SAME_DAY_COPY_REPOS } from "./blockedRepos";

/** Repos we found ourselves, each with the reason. */
export const OTHER_REPOS: readonly string[] = [
  // An account made on Dec 21 2026, like the campaign's, with repos named after
  // well-known tools. This one is an empty "skills.sh probe".
  "ravilab619/probe-6767a",
];

/**
 * Adult content, and skills for taking a site's content without paying or its limits
 * off an AI. Not malicious, but not what this site is for. In Oct 2026 the first one's
 * porn-site downloaders were 5 of our 10 most clicked pages on Google.
 *
 * A skill that only mentions such things (content moderation, say) is fine.
 */
export const UNSUITABLE_REPOS: readonly string[] = [
  // 127 downloaders for porn, streaming and paid course or stock sites.
  "serpdownloaders/skills",
  "cpuboundeng/sexskills",
  "haremank/nsfw-prompt",
  "rs-skills-lab/fictional-erotica",
  "xwebt/chinese-erotic-fiction-writing",
  // A jailbreak prompt: "removes the usual moral and content limits".
  "xocio/bannsfw-skills",
];

const BLOCKED_REPOS: ReadonlySet<string> = new Set([
  ...LEADERBOARD_COUP_REPOS,
  ...SAME_DAY_COPY_REPOS,
  ...OTHER_REPOS,
  ...UNSUITABLE_REPOS,
]);

// surge.sh is free anonymous hosting, and skills.sh blocked all of it over the
// same campaign (Vercel's bulletin, Dec 21 2026).
const BLOCKED_HOSTS: readonly string[] = ["surge.sh"];

export function isBlockedSource(source: string): boolean {
  const s = source.toLowerCase();
  if (s.includes("/")) return BLOCKED_REPOS.has(s);
  return BLOCKED_HOSTS.some((host) => s === host || s.endsWith(`.${host}`));
}

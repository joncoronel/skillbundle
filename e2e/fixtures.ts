/**
 * Skills the specs open. All of them are in the made-up catalog that e2e/seed.mjs
 * puts in a local database; change the two together.
 */

/** GitHub-sourced skill. */
const GITHUB_SKILL = {
  org: "vercel-labs",
  repo: "skills",
  skillId: "find-skills",
} as const;

export const GITHUB_SKILL_PATH = `/${GITHUB_SKILL.org}/${GITHUB_SKILL.repo}/${GITHUB_SKILL.skillId}`;
export const GITHUB_REPO_PATH = `/${GITHUB_SKILL.org}/${GITHUB_SKILL.repo}`;
export const GITHUB_ORG_PATH = `/${GITHUB_SKILL.org}`;

/** Well-known (dotted-domain) source. */
const WELL_KNOWN = {
  source: "open.feishu.cn",
} as const;

export const WELL_KNOWN_SOURCE_PATH = `/site/${WELL_KNOWN.source}`;

/** A skill with three versions, so there is one to step back to and one before that. */
export const HISTORY_SKILL_PATH = "/pbakaus/impeccable/impeccable";

/** A skill with copies, for the Copies section: its repo was renamed, and another repo has
 *  the same file. */
export const COPIES_SKILL_PATH = "/acme/new-name/copied";

/** A skill whose description is cut short, with a way to see the rest. */
export const LONG_SKILL_PATH = "/vercel-labs/skills/write-skills";

/** A skill with a colon in its name. */
export const COLON_SKILL_PATH = "/acme/colons/react:components";

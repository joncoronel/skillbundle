import { safeDecode } from "@shared/safeDecode";

/**
 * Adding a skill from a GitHub repo (/add): what the server answers, for the page and the
 * server both. How it works: docs/skill-lifecycle.md "Added by hand".
 */

/** The most skills one request can ask for. */
export const MAX_PER_REQUEST = 20;

export type RepoSkill = {
  skillId: string;
  name: string;
  description: string;
  /** Of the SKILL.md in the repo. */
  path: string;
};

/**
 * - "new": can be asked for.
 * - "asked": was, and isn't listed yet.
 * - "listed": in the catalog.
 */
export type SkillState = "new" | "asked" | "listed";

/**
 * - "new": never seen, so it's reviewed first.
 * - "waiting": asked for before, and not reviewed yet.
 * - "known": its skills go straight in.
 */
export type RepoStanding = "new" | "waiting" | "known";

export type FoundRepo = {
  /** As the catalog writes it, for links. */
  source: string;
  /** As GitHub writes it. */
  fullName: string;
  standing: RepoStanding;
  skills: (RepoSkill & {
    state: SkillState;
    /** When listed: the source its page is under, the repo's old name if it was renamed. */
    listedUnder?: string;
  })[];
  /** There are more than we read. A link to one folder finds the skills in it. */
  hasMore: boolean;
};

/** Refusals are returned, not thrown: errors are masked in production. */
export type AddResult<T> =
  { ok: true; result: T } | { ok: false; message: string; cancelled?: true };

/** The folder a GitHub link points at, "" for the whole repo. A branch name with a slash
 *  in it can't be told from a folder, so this is a hint and not an address. */
export function folderInLink(link: string): string {
  const path = link
    .trim()
    .split(/[?#]/)[0]!
    .match(/github\.com\/[^/]+\/[^/]+\/(?:tree|blob)\/[^/]+\/(.+)$/i)?.[1];
  return safeDecode(path ?? "").replace(/\/?(SKILL\.md)?\/*$/i, "");
}

export const isInFolder = (path: string, folder: string) =>
  folder !== "" && path.startsWith(`${folder}/`);

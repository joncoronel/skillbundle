import "@tanstack/react-start/server-only";
import {
  fetchRepoTree,
  indexSkillMds,
  parseSkillMdName,
  rawGitHubUrl,
  type RepoMetadata,
} from "@shared/github";
import { readTextUpTo } from "@shared/readText";
import { kebabCase } from "@shared/skillMatch";
import { extractFrontmatterDescription } from "@shared/skillMd";
import { isInFolder, type RepoSkill } from "@/lib/add-skill";
import { isSafeCommandSkillId } from "@/lib/install-commands";

/** Reads the skills in a GitHub repo, for /add. */

/** Each is a request, and a Worker makes six at once. */
const MAX_FILES = 60;
const AT_ONCE = 6;
const MAX_BYTES = 500_000;
const TIMEOUT_MS = 15_000;
/** Longer is cut on the page anyway. */
const MAX_DESCRIPTION = 1000;

/** GitHub didn't give us the repo's files. */
export class RepoUnreadable extends Error {}

/** Where the reviewed file is, and where the jobs will fetch it from. */
export const skillFileUrl = (repo: RepoMetadata, path: string) =>
  rawGitHubUrl(
    repo.fullName,
    repo.defaultBranch,
    path.split("/").map(encodeURIComponent).join("/"),
  );

export async function listRepoSkills(
  repo: RepoMetadata,
  folder: string,
): Promise<{ skills: RepoSkill[]; hasMore: boolean }> {
  const [owner, name] = repo.fullName.split("/") as [string, string];
  const tree = await fetchRepoTree(owner, name, [repo.defaultBranch]);
  if (!tree || typeof tree === "string") throw new RepoUnreadable();
  const paths = indexSkillMds(tree.entries).candidates;
  const asked = paths.filter((path) => isInFolder(path, folder));
  // The nearest first: a repo's own skills are rarely deeper than its test files.
  const ordered = [...(asked.length > 0 ? asked : paths)].sort(
    (a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b),
  );
  return {
    skills: await readSkills(repo, ordered.slice(0, MAX_FILES)),
    hasMore: ordered.length > MAX_FILES || tree.truncated,
  };
}

/** The ones among these files that the CLI could install. Copies of one skill in several
 *  folders count once. */
export async function readSkills(
  repo: RepoMetadata,
  paths: readonly string[],
): Promise<RepoSkill[]> {
  const read = new Map<string, RepoSkill | null>();
  const queue = paths.values();
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (const path of queue) {
        const text = await readFile(skillFileUrl(repo, path));
        read.set(path, text === null ? null : parseSkill(path, text));
      }
    }),
  );
  const byId = new Map<string, RepoSkill>();
  for (const path of paths) {
    const skill = read.get(path);
    if (skill && !byId.has(skill.skillId)) byId.set(skill.skillId, skill);
  }
  return [...byId.values()];
}

async function readFile(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.ok) return await readTextUpTo(res, MAX_BYTES);
    await res.body?.cancel();
  } catch (e) {
    console.warn(`add skill: could not read ${url}`, String(e));
  }
  return null;
}

/** The CLI wants a name and a description, and skills.sh makes the id out of the name. */
export function parseSkill(path: string, text: string): RepoSkill | null {
  const name = parseSkillMdName(text)?.trim();
  const description = extractFrontmatterDescription(text)?.trim();
  if (!name || name.length > 100 || !description) return null;
  const skillId = kebabCase(name);
  if (!isSafeCommandSkillId(skillId)) return null;
  return {
    skillId,
    name,
    description: description.slice(0, MAX_DESCRIPTION),
    path,
  };
}

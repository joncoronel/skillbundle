import "@tanstack/react-start/server-only";
import {
  fetchAccountCreated,
  fetchRepoMetadata,
  type RepoMetadata,
} from "@shared/github";
import {
  folderInLink,
  MAX_PER_REQUEST,
  type AddResult,
  type FoundRepo,
} from "@/lib/add-skill";
import {
  listRepoSkills,
  readSkills,
  RepoUnreadable,
  skillFileUrl,
} from "@/lib/read-repo-skills";
import { extractRepoSlug } from "@/lib/repo-match";
import type { Database } from "@/server/d1/database";
import { charge, MatchRefusal } from "@/server/d1/match-limits";
import { getRepoState, saveRequest } from "@/server/d1/skill-requests";

/**
 * Adding skills, after the bot check (src/server/add-skill.ts). Everything about a repo is
 * read from GitHub here, both times: what the browser sends is only which link and which
 * files.
 */

export type AddDeps = {
  db: Database;
  /** The visitor's hashed IP, which the limits are counted by. */
  visitor: string;
  /** Has the jobs Worker list what is approved now. */
  startListing: () => Promise<void>;
};

const refuse = (message: string) => ({ ok: false as const, message });

const NOT_A_REPO = refuse(
  "That isn’t a link to a GitHub repo. It should look like github.com/owner/repo.",
);
const UNREADABLE = refuse(
  "We couldn’t read that repo. Check the link, and that the repo is public.",
);
const REFUSED = refuse("We don’t list skills from this repo.");

/** The repo and how it stands with us, or why not. */
async function openRepo(db: Database, link: string) {
  const slug = link.length <= 500 ? extractRepoSlug(link) : null;
  if (!slug) return NOT_A_REPO;
  const repo = await fetchRepoMetadata(slug.owner, slug.repo);
  // Our token can see private repos of ours, and nobody else should.
  if (!repo || repo.private) return UNREADABLE;
  const source = repo.fullName.toLowerCase();
  const state = await getRepoState(db, source, repo.id);
  if (state.standing === "refused") return REFUSED;
  return {
    ok: true as const,
    repo,
    source,
    state: { ...state, standing: state.standing },
  };
}

const found = (
  repo: RepoMetadata,
  source: string,
  state: {
    standing: FoundRepo["standing"];
    listed: Map<string, string>;
    asked: Set<string>;
  },
  { skills, hasMore }: Awaited<ReturnType<typeof listRepoSkills>>,
): FoundRepo => ({
  source,
  fullName: repo.fullName,
  standing: state.standing,
  hasMore,
  skills: skills.map((skill) => {
    const listedUnder = state.listed.get(skill.skillId);
    if (listedUnder) return { ...skill, state: "listed", listedUnder };
    return {
      ...skill,
      state: state.asked.has(skill.skillId) ? "asked" : "new",
    };
  }),
});

export async function findSkills(
  link: string,
  { db, visitor }: Pick<AddDeps, "db" | "visitor">,
): Promise<AddResult<FoundRepo>> {
  return answered(async () => {
    if (!extractRepoSlug(link)) return NOT_A_REPO;
    await charge(db, ["skillLookup"], visitor);
    const opened = await openRepo(db, link);
    if (!opened.ok) return opened;
    const { repo, source, state } = opened;
    const read = await listRepoSkills(repo, folderInLink(link));
    return { ok: true, result: found(repo, source, state, read) };
  });
}

/** Asks for the skills in these files. True when they go straight in. */
export async function requestSkills(
  { link, paths }: { link: string; paths: string[] },
  { db, visitor, startListing }: AddDeps,
): Promise<AddResult<{ isKnown: boolean }>> {
  return answered(async () => {
    if (
      paths.length === 0 ||
      paths.length > MAX_PER_REQUEST ||
      !paths.every(isSkillPath)
    )
      return refuse(`Pick between 1 and ${MAX_PER_REQUEST} skills.`);
    await charge(db, ["skillRequest"], visitor);
    const opened = await openRepo(db, link);
    if (!opened.ok) return opened;
    const { repo, source, state } = opened;
    const skills = (await readSkills(repo, paths)).filter(
      (s) => !state.listed.has(s.skillId),
    );
    if (skills.length === 0)
      return refuse("Those skills are already listed, or can’t be read.");
    const isKnown = state.standing === "known";
    const account = isKnown
      ? null
      : await fetchAccountCreated(repo.fullName.split("/")[0]!);
    await saveRequest(db, {
      source,
      isKnown,
      isAnotherRepo: state.isAnotherRepo,
      stars: repo.stars,
      accountCreated: account?.status === "ok" ? account.created : null,
      skills: skills.map((s) => ({
        skillId: s.skillId,
        name: s.name,
        description: s.description,
        fileUrl: skillFileUrl(repo, s.path),
      })),
    });
    if (isKnown) await startListing();
    return { ok: true, result: { isKnown } };
  });
}

/** A SKILL.md inside the repo, and nothing that could lead out of it. */
function isSkillPath(path: string): boolean {
  const parts = path.split("/");
  return (
    path.length <= 500 &&
    parts.at(-1)!.toLowerCase() === "skill.md" &&
    parts.every((part) => part !== "" && part !== "." && part !== "..")
  );
}

async function answered<T>(
  run: () => Promise<AddResult<T>>,
): Promise<AddResult<T>> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof MatchRefusal) return refuse(e.message);
    if (e instanceof RepoUnreadable) return UNREADABLE;
    console.error("add skill failed", e);
    return refuse("Something went wrong on our side. Try again in a minute.");
  }
}

import { isGitHubSource } from "./skill-urls";

/**
 * What each well-known source can be installed from, keyed by source: the base
 * `npx skills add` takes, and the skill names its index advertises. Comes from
 * `getWellKnownIndexes` (src/server/d1/catalog.ts). A source absent from
 * the map has no usable index, and an id absent from `skills` is not
 * installable through it.
 *
 * `basePath` is carried because the install base is not always
 * `https://{source}`: mintlify.com publishes under `/docs`. It is one segment
 * or empty, chosen by the prober from a fixed list, never from a response.
 *
 * Required on every builder below, not defaulted. A caller that forgets it
 * would silently get no command for every site skill, which shipped twice on
 * this branch before the parameter was made explicit. GitHub-only callers pass
 * `{}`.
 */
export type WellKnownIndexes = Record<
  string,
  { basePath: string; skills: string[] }
>;

// Strict allowlist for identifiers interpolated into copyable shell
// commands. Sources are "owner/repo" or a bare domain; skill ids are slugs.
// Anything outside this charset is excluded rather than escaped — correct
// escaping is shell-dependent (bash/zsh/PowerShell/cmd), exclusion is
// unambiguous, and a skill that needs escaping is a skill we don't trust.
//
// The leading lookahead rejects a segment that is exactly "." or "..". The
// charset alone admits both, and these values are also interpolated into URL
// PATHS (e.g. the GitHub API call in loadStars, which carries a token), where
// RFC 3986 dot-segment resolution would collapse `/repos/../x` onto `/x` — a
// different endpoint. `encodeURIComponent` does NOT help: `.` is unreserved,
// so it re-emits ".." unchanged. Rejecting here is the only thing that closes
// it, and it costs nothing real — GitHub does not permit an owner or repo
// named "." or "..", and only exact dot segments are special ("..." is an
// ordinary name and still passes).
const SAFE_SEGMENT = /^(?!\.{1,2}$)[A-Za-z0-9._-]+$/;
// A skill's name can also hold colons (`react:components`). They mean nothing to a shell
// here, or in a URL path. A source can't: src/lib/compare.ts splits the two at the first.
const SAFE_SKILL_ID = /^(?!\.{1,2}$)[A-Za-z0-9._:-]+$/;

export function isSafeCommandSource(source: string): boolean {
  const parts = source.split("/");
  return (
    parts.length >= 1 &&
    parts.length <= 2 &&
    parts.every((p) => p.length > 0 && SAFE_SEGMENT.test(p))
  );
}

export function isSafeCommandSkillId(id: string): boolean {
  return SAFE_SKILL_ID.test(id);
}

/**
 * Does this (source, skillId) pair look like a real skill reference?
 *
 * The skill routes use this as their 404 guard. It used to be spelled
 * "`buildSkillInstallCommand` returned null", which stopped working the moment
 * a command could be legitimately absent — a well-known skill with no reachable
 * index still has a page, it just has nothing to copy.
 */
export function isSafeSkillRef(source: string, skillId: string): boolean {
  return isSafeCommandSource(source) && isSafeCommandSkillId(skillId);
}

/**
 * What `npx skills add` takes for this source, or null when it takes nothing.
 *
 * The one place the GitHub / well-known split is decided. A GitHub source is
 * its own `owner/repo` shorthand. A well-known source is only reachable through
 * an absolute URL, and only when its domain serves a skills index the prober
 * could reach, which is what the map records. Why, and what it costs: shared/wellKnownProbe.ts.
 *
 * `skillId` narrows the well-known case further: the CLI matches `--skill`
 * against the names in that index, so a skill the index does not name has no
 * command even when its domain does. Pass it for a single-skill command, omit
 * it for a whole-source one.
 */
export function installBase(
  source: string,
  wellKnown: WellKnownIndexes,
  skillId?: string,
): string | null {
  if (!isSafeCommandSource(source)) return null;
  if (isGitHubSource(source)) return source;
  const entry = wellKnown[source];
  if (!entry || entry.skills.length === 0) return null;
  if (skillId !== undefined && !entry.skills.includes(skillId)) return null;
  if (entry.basePath === "") return `https://${source}`;
  // The segment goes into a command the reader pastes into a shell, so it gets
  // the same allowlist treatment as every other identifier here rather than
  // being trusted for its provenance.
  if (!SAFE_SEGMENT.test(entry.basePath)) return null;
  return `https://${source}/${entry.basePath}`;
}

/**
 * The single-skill install command (detail pages, OG images), or null when
 * there isn't one to give. Null is a real answer here, not an error: callers
 * render nothing rather than 404.
 */
export function buildSkillInstallCommand(
  source: string,
  skillId: string,
  wellKnown: WellKnownIndexes,
): string | null {
  if (!isSafeSkillRef(source, skillId)) return null;
  const base = installBase(source, wellKnown, skillId);
  return base === null ? null : `npx skills add ${base} --skill ${skillId}`;
}

/**
 * The source-level install command shown on a source's directory page. With no
 * `--skill` flag the CLI lists every skill the source publishes and prompts for
 * a selection, which is the whole point of offering it beside the per-skill
 * commands.
 *
 * A well-known source gets one only when the prober reached its index; see
 * `installBase`.
 */
export function buildSourceInstallCommand(
  source: string,
  wellKnown: WellKnownIndexes,
): string | null {
  const base = installBase(source, wellKnown);
  return base === null ? null : `npx skills add ${base}`;
}

/**
 * One command for a whole selection: one `npx skills add` per source, joined
 * with `&&`. Skills with no command (an unsafe identifier, or a site whose index
 * doesn't name them) are left out, so the result can be empty.
 */
export function buildSelectionInstallCommand(
  skills: { source: string; skillId: string }[],
  wellKnown: WellKnownIndexes,
): string {
  const flagsBySource = new Map<string, string[]>();
  for (const { source, skillId } of skills) {
    if (!buildSkillInstallCommand(source, skillId, wellKnown)) continue;
    const flags = flagsBySource.get(source) ?? [];
    flags.push(`--skill ${skillId}`);
    flagsBySource.set(source, flags);
  }
  return [...flagsBySource]
    .map(
      ([source, flags]) =>
        `npx skills add ${installBase(source, wellKnown)} ${flags.join(" ")}`,
    )
    .join(" && ");
}

/** "no-index": the domain serves none we can reach. "not-in-index": it does,
 *  and this skill is not named in it. */
export type UncoveredReason = "no-index" | "not-in-index";

/**
 * Why a well-known source cannot install this skill.
 *
 * Two different facts, and saying the first when the second is true is a lie
 * the reader can check: smithery.ai's index names 1 of the 8 skills we list,
 * and its source page prints a working command from that same index.
 */
export function uncoveredReason(
  source: string,
  wellKnown: WellKnownIndexes,
): UncoveredReason {
  const entry = wellKnown[source];
  return entry && entry.skills.length > 0 ? "not-in-index" : "no-index";
}

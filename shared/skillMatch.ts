/**
 * The "does this SKILL.md frontmatter `name` correspond to this catalog slug?"
 * question, in TWO rules over one comparator.
 *
 * `matchesSkillIdExactly` is strict and is tried on every candidate first.
 * `matchesSkillId` is loose, and only gets what that left over
 * (discoveryPlacement.ts).
 *
 * `matchesSkillId`'s looseness (exact name, exact kebab, kebab prefix) exists
 * because skills.sh derives slugs from names in non-obvious ways. Known
 * looseness, parked in TODO.md: bare `startsWith` has no word boundary, so slug
 * "test" matches a file named "Testing Library Helper". Tightening it to
 * `skillId + "-"` is a behaviour change for the whole existing catalog.
 */
export function kebabCase(name: string): string {
  // Mirrors `normalizeSkillName` in the official CLI (vercel-labs/skills,
  // src/skills.ts): `name.toLowerCase().replace(/[\s_]+/g, "-")`. This used to
  // omit `_`, which was a near-copy missing one character class rather than a
  // deliberate difference — and it showed up in the wild: the bind audit's first
  // production run flagged `github/gh-aw/http-mcp-headers` as not corresponding
  // to its own file, whose name is `http_mcp_headers`. Under the CLI's rule those
  // are the same string.
  //
  // Keep this in step with the CLI rather than with intuition. It is the
  // reference implementation of "what does this name normalise to", and the whole
  // catalog is populated from an ecosystem that follows it.
  return name.toLowerCase().replace(/[\s_]+/g, "-");
}

/**
 * Fold separator runs to `-`, WITHOUT lowercasing.
 *
 * For the slug side of a comparison, where `kebabCase` would throw away case.
 * Separators are noise and fold; case is signal and does not.
 */
export function foldSeparators(slug: string): string {
  return slug.replace(/[\s_]+/g, "-");
}

export function matchesSkillId(fmName: string, skillId: string): boolean {
  const kebab = kebabCase(fmName);
  // The slug side folds separators too, so `matchesSkillIdExactly` stays a
  // SUBSET of this. Without it the strict matcher accepted pairs the loose one
  // rejected.
  //
  // Widening only ever adds matches to THIS function — but discovery's scan is
  // first-match-wins, so a newly-matching row can take a file another row would
  // otherwise have had.
  const slug = foldSeparators(skillId);
  return fmName === skillId || kebab === slug || kebab.startsWith(slug);
}

/**
 * The same question WITHOUT the prefix arm.
 *
 * Tried across EVERY candidate before any of them is offered to the loose rule. In one
 * pass over an ordered list the loose rule takes the wrong file: given
 * `a-sdk/SKILL.md` (name `vercel-ai-sdk`) listed before `z-ai/SKILL.md` (name
 * `vercel-ai`), it binds slug `vercel-ai` to a-sdk on the prefix rule. The invariant to
 * keep is that global two-phase order, not "exact lookups come first in the loop".
 */
export function matchesSkillIdExactly(
  fmName: string,
  skillId: string,
): boolean {
  // Both sides fold SEPARATORS; only the name side folds case.
  //
  // Folding neither was a regression: a repo `owner/agent_skills` with a root
  // SKILL.md named `agent_skills` compared "agent-skills" against the raw typed
  // "agent_skills" and refused a file whose name is character-for-character what
  // the caller typed.
  //
  // Folding BOTH with `kebabCase` was a worse one: it lowercases, and skills.sh's slugs
  // are lowercase, so a difference in case is a signal and a separator is noise.
  return kebabCase(fmName) === foldSeparators(skillId);
}

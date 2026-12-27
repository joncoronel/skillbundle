/**
 * Reading a SKILL.md and its address. Pure, so the jobs Worker (jobs/src/) can
 * use the same rules as Convex.
 */

export function extractFrontmatterDescription(content: string): string | null {
  // YAML frontmatter is between --- markers
  const match = content.match(/^---\s*\n([\s\S]*?)\n---/);
  if (!match) return null;

  const frontmatter = match[1];

  // Single-line: `description: text` or `description: "text"`.
  // Use [ \t]* (not \s*) so the match can't accidentally span newlines and
  // truncate an implicit multi-line value at the first wrapped line.
  const singleLine = frontmatter.match(
    /^description:[ \t]*["']?([^\s|>"'].*?)["']?[ \t]*$/m,
  );
  if (singleLine) return singleLine[1].trim();

  // Block scalar: `description: |` or `description: >` followed by indented lines.
  const blockScalar = frontmatter.match(
    /^description:[ \t]*[|>]-?[ \t]*\n((?:[ \t]+.*(?:\n|$))*)/m,
  );
  if (blockScalar) {
    const folded = blockScalar[1]
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .join(" ")
      .trim();
    if (folded) return folded;
  }

  // Implicit multi-line plain scalar — value starts on the next line, indented,
  // with no `|`/`>` indicator. YAML folds such lines into a single space-joined string.
  const plainMultiline = frontmatter.match(
    /^description:[ \t]*\n((?:[ \t]+.+(?:\n|$))+)/m,
  );
  if (plainMultiline) {
    const folded = plainMultiline[1]
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .join(" ")
      .trim();
    if (folded) return folded;
  }

  return null;
}

export function extractBodyContent(raw: string): string | null {
  // Strip YAML frontmatter (between --- markers), return remaining markdown body
  const match = raw.match(/^---\s*\n[\s\S]*?\n---\s*\n?([\s\S]*)/);
  if (match) {
    const body = match[1].trim();
    return body || null;
  }
  // No frontmatter — treat the whole content as the body
  const trimmed = raw.trim();
  return trimmed || null;
}

/**
 * Pull `version` out of SKILL.md frontmatter, for the version archive's
 * timeline ("4.0.3 → 4.0.4" reads far better than a hash delta, and a major
 * bump is a real severity signal).
 *
 * Deliberately STRICT where `extractFrontmatterDescription` is forgiving.
 * A description is prose that authors wrap, quote, and fold across lines, so its
 * parser has to cope with block scalars. A version is a short scalar on one line
 * or it is not a version. Matching anything looser would turn a malformed field
 * into a fake "version changed" event, and the entire value of this field is
 * that when it does report a bump, the bump is real.
 *
 * Returns null when absent, which is the common case — most skills declare no
 * version, so this enriches the timeline rather than carrying it.
 */
export function extractFrontmatterVersion(content: string): string | null {
  const match = content.match(/^---\s*\n([\s\S]*?)\n---/);
  if (!match) return null;
  const single = match[1].match(
    /^version:[ \t]*["']?([A-Za-z0-9][A-Za-z0-9.+_-]*)["']?[ \t]*$/m,
  );
  return single ? single[1].trim() : null;
}

/**
 * Recover a tree path from a stored raw URL.
 *
 * `skillMdUrl` is built by `rawGitHubUrl` as
 * `https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{path...}`, and the
 * tree indexes SHAs by that trailing path. Nothing else on the row records it,
 * so the URL is the only place to get it back.
 *
 * Returns null on anything that does not match the shape, which is the correct
 * outcome for a GitHub-only row pointing somewhere unexpected: skip it and let
 * the timer handle that skill.
 */
export function pathFromRawUrl(
  url: string,
): { branch: string; path: string } | null {
  const match = url.match(
    /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/([^/]+)\/(.+)$/,
  );
  // The branch used to be matched and thrown away, which is why a repo whose
  // default is neither `main` nor `master` could never be swept: both guesses
  // 404, no `repoSweepState` row is ever written, so it can never LEARN its
  // branch and is excluded forever — with its skills falling back to the
  // 30-day content timer. Discovery already resolved the real branch and baked
  // it into this very URL.
  return match ? { branch: match[1], path: match[2] } : null;
}

/**
 * Reading a SKILL.md and its address. Pure, so the jobs Worker (jobs/src/) can
 * use the same rules as Convex.
 */

/**
 * Splits a file at its `---` fences. Null when it has no frontmatter.
 *
 * Done by position rather than with one pattern: `/^---\s*\n([\s\S]*?)\n---/`
 * takes time by the square of the length on a file made of blank lines, and
 * strangers write these files.
 */
function splitFrontmatter(
  raw: string,
): { frontmatter: string; body: string } | null {
  if (!raw.startsWith("---")) return null;
  const text = raw.slice(3).search(/\S/);
  const gap = text === -1 ? raw.slice(3) : raw.slice(3, 3 + text);
  const lastBreak = gap.lastIndexOf("\n");
  if (lastBreak === -1) return null;
  const start = 3 + lastBreak + 1;
  const end = raw.indexOf("\n---", start);
  if (end !== -1) {
    return { frontmatter: raw.slice(start, end), body: raw.slice(end + 4) };
  }
  // Two fences with only blank lines between them.
  if (raw.startsWith("---", start) && gap.indexOf("\n") !== lastBreak) {
    return { frontmatter: "", body: raw.slice(start + 3) };
  }
  return null;
}

/** `description: text` or `description: "text"`, on one line. By hand for the same
 *  reason: the pattern for it is slow on a long run of spaces. */
function oneLineDescription(frontmatter: string): string | null {
  for (const line of frontmatter.split(/[\n\r\u2028\u2029]/)) {
    if (!line.startsWith("description:")) continue;
    const value = line
      .slice("description:".length)
      .replace(/^[ \t]+/, "")
      .replace(/^["']/, "");
    // `|` and `>` start a block, below.
    if (value === "" || /^[\s|>"']/.test(value)) continue;
    // From the end by hand: `/[ \t]+$/` retries at every space.
    let end = value.length;
    while (value[end - 1] === " " || value[end - 1] === "\t") end--;
    if (end > 1 && /["']/.test(value[end - 1])) end--;
    return value.slice(0, end).trim();
  }
  return null;
}

export function extractFrontmatterDescription(content: string): string | null {
  const frontmatter = splitFrontmatter(content)?.frontmatter;
  if (frontmatter === undefined) return null;

  const singleLine = oneLineDescription(frontmatter);
  if (singleLine !== null) return singleLine;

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
  // The markdown after the frontmatter, or the whole file without any.
  const body = (splitFrontmatter(raw)?.body ?? raw).trim();
  return body || null;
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
  const frontmatter = splitFrontmatter(content)?.frontmatter;
  if (frontmatter === undefined) return null;
  const single = frontmatter.match(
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

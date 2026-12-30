import { describe, expect, test } from "vitest";
import { extractFrontmatterVersion, pathFromRawUrl } from "../shared/skillMd";

const raw = (path: string) =>
  `https://raw.githubusercontent.com/owner/repo/main/${path}`;

describe("pathFromRawUrl", () => {
  test("recovers the tree path from a stored raw URL", () => {
    expect(pathFromRawUrl(raw("skills/alpha/SKILL.md"))).toEqual({
      branch: "main",
      path: "skills/alpha/SKILL.md",
    });
    // As GitHub's file list has it, and a "%" of its own is left alone.
    expect(pathFromRawUrl(raw("%40acme/my%20x/SKILL.md"))?.path).toBe(
      "@acme/my x/SKILL.md",
    );
    expect(pathFromRawUrl(raw("100%/SKILL.md"))?.path).toBe("100%/SKILL.md");
    expect(pathFromRawUrl(raw("SKILL.md"))).toEqual({
      branch: "main",
      path: "SKILL.md",
    });
  });

  test("recovers the BRANCH too, including non-main defaults", () => {
    // The branch segment used to be matched and discarded, so a repo whose
    // default is neither main nor master 404'd on both guesses, never got a
    // sweep-state row, and could therefore never learn its own branch.
    expect(
      pathFromRawUrl(
        "https://raw.githubusercontent.com/o/r/develop/skills/a/SKILL.md",
      ),
    ).toEqual({ branch: "develop", path: "skills/a/SKILL.md" });
  });

  test("returns null for anything that is not a raw.githubusercontent URL", () => {
    // A non-match must not become a bogus path: it would miss in shaByPath and
    // be silently treated as a deleted file forever.
    expect(pathFromRawUrl("https://example.com/a/b/c/SKILL.md")).toBeNull();
    expect(
      pathFromRawUrl("https://github.com/owner/repo/blob/main/SKILL.md"),
    ).toBeNull();
    expect(pathFromRawUrl("")).toBeNull();
  });

  test("returns null when there is no path after the branch", () => {
    expect(
      pathFromRawUrl("https://raw.githubusercontent.com/o/r/main/"),
    ).toBeNull();
  });
});

test("extractFrontmatterVersion reads a declared version", () => {
  expect(
    extractFrontmatterVersion("---\nname: x\nversion: 4.0.4\n---\nb"),
  ).toBe("4.0.4");
});

test("extractFrontmatterVersion tolerates quotes and prerelease tags", () => {
  expect(
    extractFrontmatterVersion(`---\nname: x\nversion: "1.2.3-beta.1"\n---\nb`),
  ).toBe("1.2.3-beta.1");
  expect(extractFrontmatterVersion(`---\nname: x\nversion: '2'\n---\nb`)).toBe(
    "2",
  );
});

test("extractFrontmatterVersion returns null when absent", () => {
  expect(extractFrontmatterVersion("---\nname: x\n---\nb")).toBeNull();
  expect(extractFrontmatterVersion("no frontmatter at all")).toBeNull();
});

test("extractFrontmatterVersion ignores a version outside the frontmatter", () => {
  // A body mentioning "version: 9.9.9" in prose must not be mistaken for a
  // declaration, or the timeline reports bumps that never happened.
  const raw = `---\nname: x\n---\n\nUpgrade with version: 9.9.9 in your config.`;
  expect(extractFrontmatterVersion(raw)).toBeNull();
});

test("extractFrontmatterVersion rejects a block scalar", () => {
  // Deliberately stricter than extractFrontmatterDescription. A version is a
  // short scalar on one line or it is not a version — matching looser would
  // turn a malformed field into a fake "version changed" event.
  expect(
    extractFrontmatterVersion(`---\nname: x\nversion: |\n  4.0.4\n---\nb`),
  ).toBeNull();
});

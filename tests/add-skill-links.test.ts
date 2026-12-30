import { describe, expect, test } from "vitest";
import { folderInLink } from "@/lib/add-skill";
import { rawToBlobUrl } from "@/lib/github-urls";
import { extractRepoSlug } from "@/lib/repo-match";

/** What the Add a skill page makes of the links people have at hand. */
describe("links to one skill", () => {
  test.each([
    "https://github.com/acme/kit/tree/main/skills/pdf",
    "https://github.com/acme/kit/blob/main/skills/pdf/SKILL.md",
    "https://github.com/acme/kit/blob/main/skills/pdf/SKILL.md?plain=1#L10",
    "https://raw.githubusercontent.com/acme/kit/main/skills/pdf/SKILL.md",
    "https://raw.githubusercontent.com/acme/kit/refs/heads/main/skills/pdf/SKILL.md",
  ])("%s", (link) => {
    const url = rawToBlobUrl(link);
    expect(extractRepoSlug(url)).toEqual({ owner: "acme", repo: "kit" });
    expect(folderInLink(url)).toBe("skills/pdf");
  });

  test("a link to the repo, or its only file, points at no folder", () => {
    expect(folderInLink("https://github.com/acme/kit")).toBe("");
    expect(folderInLink("https://github.com/acme/kit/blob/main/SKILL.md")).toBe(
      "",
    );
  });
});

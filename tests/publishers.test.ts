import { describe, expect, it } from "vitest";
import {
  likelyPublishers,
  ownerPart,
  type PublisherHit,
} from "../src/lib/search/publishers";

const hit = (owner: string, topInstalls: number): PublisherHit => ({
  owner,
  topInstalls,
  skillCount: 1,
  isOfficial: false,
});
const names = (text: string, ...found: PublisherHit[]) =>
  likelyPublishers(text, found).map((p) => p.owner);

describe("publishers for a search", () => {
  it("offers a known one from a few letters, the most installed first", () => {
    expect(
      names("matt", hit("guia-matthieu", 1600), hit("mattpocock", 1_779_000)),
    ).toEqual(["mattpocock"]);
    expect(
      names("verc", hit("vercel", 100_000), hit("vercel-labs", 4.9e6)),
    ).toEqual(["vercel-labs", "vercel"]);
  });

  it("doesn't take an ordinary word for a stranger's name", () => {
    expect(names("pdf", hit("pdfnoodle", 173))).toEqual([]);
    expect(names("find", hit("findddx", 78))).toEqual([]);
    expect(names("design", hit("outclass.design", 73_000))).toEqual([]);
  });

  it("finds anybody by most of their name", () => {
    expect(names("emilchrist", hit("emilchristensen", 109))).toEqual([
      "emilchristensen",
    ]);
  });

  it("puts a whole name first, however it's written", () => {
    expect(
      names("shadcn ui", hit("shadcn-ui", 5), hit("shadcn-uikit", 9e5)),
    ).toEqual(["shadcn-ui", "shadcn-uikit"]);
  });

  it("allows for the middle of a famous name, or a misspelling", () => {
    expect(names("feishu", hit("open.feishu.cn", 1e6))).toEqual([
      "open.feishu.cn",
    ]);
    expect(names("antropic", hit("anthropics", 1.3e6))).toEqual(["anthropics"]);
  });

  it("reads the publisher out of a handle or a repo", () => {
    expect(ownerPart("@vercel-labs")).toBe("vercel-labs");
    expect(ownerPart(" vercel-labs/skills")).toBe("vercel-labs");
    expect(names("v", hit("vercel", 1e6))).toEqual([]);
  });
});

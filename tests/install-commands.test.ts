/**
 * Unit tests for src/lib/install-commands.ts.
 *
 * Pure functions. Covers command grouping,
 * the identifier allowlist that guards copyable shell commands, and the
 * single-skill builder used by the detail pages / OG images.
 */
import { test, expect, describe } from "vitest";
import {
  buildSelectionInstallCommand,
  buildSkillInstallCommand,
  buildSourceInstallCommand,
  isSafeSkillRef,
  isSafeCommandSource,
  isSafeCommandSkillId,
} from "../src/lib/install-commands";

describe("buildSelectionInstallCommand", () => {
  test("groups a source's skills, and joins sources with &&", () => {
    expect(
      buildSelectionInstallCommand(
        [
          { source: "owner/repo", skillId: "a" },
          { source: "example.com", skillId: "c" },
          { source: "owner/repo", skillId: "b" },
          { source: "example.com", skillId: "d" },
        ],
        { "example.com": { basePath: "", skills: ["c", "d"] } },
      ),
    ).toBe(
      "npx skills add owner/repo --skill a --skill b && npx skills add https://example.com --skill c --skill d",
    );
  });

  test("leaves out site skills their index can't install", () => {
    expect(
      buildSelectionInstallCommand(
        [
          { source: "owner/repo", skillId: "a" },
          // No index the prober could reach.
          { source: "bun.sh", skillId: "bun" },
          // An index that names one of the two.
          { source: "example.com", skillId: "listed" },
          { source: "example.com", skillId: "unlisted" },
        ],
        { "example.com": { basePath: "", skills: ["listed"] } },
      ),
    ).toBe(
      "npx skills add owner/repo --skill a && npx skills add https://example.com --skill listed",
    );
  });

  test("leaves out unsafe skill ids and keeps their safe siblings", () => {
    const ids = ["safe", "not safe", "a;b", "a$b", "a`b", "", "my_skill.v2"];
    expect(
      buildSelectionInstallCommand(
        ids.map((skillId) => ({ source: "owner/repo.name-x", skillId })),
        {},
      ),
    ).toBe("npx skills add owner/repo.name-x --skill safe --skill my_skill.v2");
  });

  test("is empty when nothing has a command", () => {
    for (const source of ["owner/repo/extra", "owner/re;po", "bun.sh"]) {
      expect(
        buildSelectionInstallCommand([{ source, skillId: "a" }], {}),
        source,
      ).toBe("");
    }
  });
});

describe("isSafeCommandSource / isSafeCommandSkillId", () => {
  test("accepts owner/repo and bare domain shapes", () => {
    expect(isSafeCommandSource("owner/repo")).toBe(true);
    expect(isSafeCommandSource("example.com")).toBe(true);
  });

  test("rejects three-segment and charset-failing sources", () => {
    expect(isSafeCommandSource("owner/repo/extra")).toBe(false);
    expect(isSafeCommandSource("owner/re po")).toBe(false);
  });

  // Dot segments are the one case the charset admits but URL path resolution
  // treats specially: these values are interpolated into API paths, and
  // `/repos/../x` collapses onto `/x`. encodeURIComponent does not help — `.`
  // is unreserved, so ".." survives it untouched.
  test("rejects exact dot segments in either position", () => {
    expect(isSafeCommandSource("..")).toBe(false);
    expect(isSafeCommandSource(".")).toBe(false);
    expect(isSafeCommandSource("../x")).toBe(false);
    expect(isSafeCommandSource("owner/..")).toBe(false);
    expect(isSafeCommandSkillId("..")).toBe(false);
  });

  test("still accepts names that merely contain dots", () => {
    expect(isSafeCommandSource("...")).toBe(true);
    expect(isSafeCommandSource("a.b/c.d")).toBe(true);
    expect(isSafeCommandSkillId("safe.id")).toBe(true);
  });

  test("rejects empty and unsafe skill ids", () => {
    expect(isSafeCommandSkillId("")).toBe(false);
    expect(isSafeCommandSkillId("has space")).toBe(false);
    expect(isSafeCommandSkillId("safe-id_v2.1")).toBe(true);
  });

  test("a colon is fine in a skill's name, and not in a source", () => {
    expect(isSafeCommandSkillId("stitch::react-components")).toBe(true);
    expect(isSafeCommandSource("owner/re:po")).toBe(false);
    expect(buildSkillInstallCommand("owner/repo", "react:components", {})).toBe(
      "npx skills add owner/repo --skill react:components",
    );
  });
});

describe("base paths", () => {
  // mintlify.com publishes its index under /docs, so its base is not
  // `https://{source}`. The prober finds it; these builders must carry it.
  test("a base with a path segment is used verbatim", () => {
    const wellKnown = {
      "mintlify.com": {
        basePath: "docs",
        skills: ["mintlify"],
      },
    };
    expect(buildSourceInstallCommand("mintlify.com", wellKnown)).toBe(
      "npx skills add https://mintlify.com/docs",
    );
    expect(
      buildSkillInstallCommand("mintlify.com", "mintlify", wellKnown),
    ).toBe("npx skills add https://mintlify.com/docs --skill mintlify");
  });

  test("a base path that is not one safe segment is refused", () => {
    // The prober can only ever store "", "docs" or "skills", but the value
    // reaches a shell command, so the builder re-checks rather than trusting it.
    const cases = ["a/b", "a b", "..", "a;rm -rf /", "/docs", "docs/"];
    for (const basePath of cases) {
      expect(
        buildSourceInstallCommand("example.com", {
          "example.com": { basePath, skills: ["a"] },
        }),
      ).toBeNull();
    }
  });
});

describe("isSafeSkillRef", () => {
  // The skill routes' 404 guard. It has to stay independent of whether a
  // command exists: a well-known skill with no installable index still has a
  // page, and this used to be spelled "buildSkillInstallCommand returned null".
  test("accepts a well-known ref that has no install command", () => {
    expect(isSafeSkillRef("bun.sh", "bun")).toBe(true);
    expect(buildSkillInstallCommand("bun.sh", "bun", {})).toBeNull();
  });

  test("rejects malformed refs", () => {
    expect(isSafeSkillRef("owner/repo/extra", "a")).toBe(false);
    expect(isSafeSkillRef("owner/repo", "has space")).toBe(false);
    expect(isSafeSkillRef("owner/..", "a")).toBe(false);
  });
});

describe("buildSkillInstallCommand", () => {
  test("GitHub source uses the --skill flag form", () => {
    expect(buildSkillInstallCommand("owner/repo", "my-skill", {})).toBe(
      "npx skills add owner/repo --skill my-skill",
    );
  });

  // `npx skills add example.com/my-skill` is what this used to emit, and the
  // CLI reads it as the GitHub repo `github.com/example.com/my-skill`. The
  // well-known form needs an absolute URL, and only works when the prober
  // reached the domain's index — which is what the map argument answers.
  test("well-known source needs its index, and uses the absolute-URL form", () => {
    expect(buildSkillInstallCommand("example.com", "my-skill", {})).toBeNull();
    expect(
      buildSkillInstallCommand("example.com", "my-skill", {
        "example.com": {
          basePath: "",
          skills: ["other-skill"],
        },
      }),
    ).toBeNull();
    expect(
      buildSkillInstallCommand("example.com", "my-skill", {
        "example.com": {
          basePath: "",
          skills: ["my-skill"],
        },
      }),
    ).toBe("npx skills add https://example.com --skill my-skill");
  });

  test("skillId with a space returns null", () => {
    expect(buildSkillInstallCommand("owner/repo", "my skill", {})).toBeNull();
  });

  test("source containing a percent-sign returns null", () => {
    expect(
      buildSkillInstallCommand("owner/re%20po", "my-skill", {}),
    ).toBeNull();
  });
});

describe("buildSourceInstallCommand", () => {
  test("a GitHub source becomes the flagless whole-repo command", () => {
    expect(buildSourceInstallCommand("vercel-labs/skills", {})).toBe(
      "npx skills add vercel-labs/skills",
    );
  });

  test("a well-known source needs a reachable index to get one", () => {
    // `npx skills add bun.sh` parses as a git remote, not a well-known source,
    // so the command has to be the absolute URL — and that only reaches
    // anything when the prober found an index. bun.sh serves none.
    expect(buildSourceInstallCommand("bun.sh", {})).toBeNull();
    expect(
      buildSourceInstallCommand("bun.sh", {
        "bun.sh": { basePath: "", skills: [] },
      }),
    ).toBeNull();
    expect(
      buildSourceInstallCommand("open.feishu.cn", {
        "open.feishu.cn": {
          basePath: "",
          skills: ["lark-approval"],
        },
      }),
    ).toBe("npx skills add https://open.feishu.cn");
  });

  test("unsafe or malformed sources get no command", () => {
    expect(buildSourceInstallCommand("owner/repo; rm -rf /", {})).toBeNull();
    expect(buildSourceInstallCommand("owner/repo/extra", {})).toBeNull();
    expect(buildSourceInstallCommand("owner/..", {})).toBeNull();
    expect(buildSourceInstallCommand("", {})).toBeNull();
  });
});

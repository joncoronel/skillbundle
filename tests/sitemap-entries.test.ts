/**
 * Unit tests for lib/sitemap-entries.ts.
 *
 * Pure function — no Convex runtime needed. The route (lib/sitemap-files.ts) is a
 * thin wrapper around it, so this covers the parts a broken sitemap fails
 * silently on: URL shape per source type, the `lastmod` rollup onto directory
 * pages, and agreement with src/server/robots.ts about what may be listed.
 */
import { test, expect, describe } from "vitest";
import {
  buildSitemapEntries,
  RESERVED_ROOT_SEGMENTS,
  SITEMAP_FILES,
  SITEMAP_SOURCE_SPLITS,
  type SitemapSkillRow,
} from "../lib/sitemap-entries";
import robots from "../src/server/robots";
import { CATEGORY_KEYS } from "../convex/lib/categories";
import { categoryHref } from "../lib/skill-urls";
import { SKILL_TAB_IDS } from "../lib/skill-urls";

const BASE = "https://skillbundle.dev";

const urls = (rows: SitemapSkillRow[]) =>
  buildSitemapEntries(rows, BASE).map((e) => e.url);

const find = (rows: SitemapSkillRow[], url: string) =>
  buildSitemapEntries(rows, BASE).find((e) => e.url === url);

const JAN = Date.UTC(2026, 0, 1);
const FEB = Date.UTC(2026, 1, 1);

describe("URL shapes", () => {
  test("a GitHub skill contributes its page, its repo and its org", () => {
    const result = urls([{ source: "owner/repo", skillId: "my-skill" }]);
    expect(result).toContain(`${BASE}/owner/repo/my-skill`);
    expect(result).toContain(`${BASE}/owner/repo`);
    expect(result).toContain(`${BASE}/owner`);
  });

  test("a well-known source is /site/-prefixed and has no org page", () => {
    const result = urls([{ source: "open.feishu.cn", skillId: "lark" }]);
    expect(result).toContain(`${BASE}/site/open.feishu.cn/lark`);
    expect(result).toContain(`${BASE}/site/open.feishu.cn`);
    // The dotted domain is one segment; there is no `/open.feishu.cn` route,
    // and emitting one would advertise a 404 (or worse, an unrelated org).
    expect(result).not.toContain(`${BASE}/open.feishu.cn`);
  });

  test("repo and org pages appear once no matter how many skills they hold", () => {
    const result = urls([
      { source: "owner/repo", skillId: "a" },
      { source: "owner/repo", skillId: "b" },
      { source: "owner/other", skillId: "c" },
    ]);
    expect(result.filter((u) => u === `${BASE}/owner/repo`)).toHaveLength(1);
    expect(result.filter((u) => u === `${BASE}/owner`)).toHaveLength(1);
    expect(result.filter((u) => u === `${BASE}/owner/other`)).toHaveLength(1);
  });

  test("every URL is absolute and singly-slashed", () => {
    for (const url of urls([{ source: "owner/repo", skillId: "a" }])) {
      expect(url.startsWith(`${BASE}/`) || url === BASE).toBe(true);
      expect(url.slice(BASE.length)).not.toContain("//");
    }
  });

  test("path segments are encoded, so no slug can break the XML", () => {
    // Defence in depth beneath the routability filter: Next interpolated
    // `url` into <loc> unescaped (lib/sitemap-files.ts escapes now), and raw
    // markup would invalidate the whole file.
    for (const url of urls([{ source: "owner/repo", skillId: "a.b_c-d" }])) {
      expect(url).not.toMatch(/[<>&"]/);
    }
  });
});

describe("unroutable rows are dropped, not escaped", () => {
  // The skill routes call isSafeSkillRef and notFound() when it fails, so
  // these slugs 404 whether they arrive raw or percent-encoded. Real catalog
  // shapes: 126 rows as of Aug 2026.
  test.each([
    [
      "a colon in the skill id",
      "google-labs-code/stitch-skills",
      "react:components",
    ],
    [
      "an ampersand in the skill id",
      "claude-office-skills/skills",
      "pdf-merge-&-split",
    ],
    [
      "a slash in the skill id (4-segment path)",
      "claude-office-skills/skills",
      "facebook/meta-ads",
    ],
    ["a colon in the source", "owner/re:po", "fine-slug"],
  ])("drops %s", (_label, source, skillId) => {
    const result = urls([{ source, skillId }]);
    for (const url of result) {
      expect(url).not.toContain("%");
    }
    expect(result.some((u) => u.includes(skillId.split("/")[0]))).toBe(false);
  });

  test("an unroutable skill contributes nothing to its parents", () => {
    const rows: SitemapSkillRow[] = [
      { source: "owner/repo", skillId: "bad:id", contentUpdatedAt: FEB },
      { source: "owner/repo", skillId: "good-id", contentUpdatedAt: JAN },
    ];
    // Only the good skill exists, and FEB never reaches the rollup.
    expect(urls(rows)).toContain(`${BASE}/owner/repo/good-id`);
    expect(find(rows, `${BASE}/owner/repo`)?.lastModified).toEqual(
      new Date(JAN),
    );
  });

  test("a source whose every skill is unroutable disappears entirely", () => {
    const result = urls([{ source: "owner/repo", skillId: "bad:id" }]);
    expect(result).not.toContain(`${BASE}/owner/repo`);
    expect(result).not.toContain(`${BASE}/owner`);
  });

  test("a dotted source with a path segment is dropped, not emitted 4 deep", () => {
    // isGitHubSource calls anything dotted well-known, so without a guard this
    // renders as /site/docs.example.com/x/a — matching no route.
    const result = urls([{ source: "docs.example.com/x", skillId: "a" }]);
    expect(result.some((u) => u.includes("docs.example.com"))).toBe(false);
  });
});

describe("lastModified", () => {
  test("a skill carries its own contentUpdatedAt", () => {
    const entry = find(
      [{ source: "owner/repo", skillId: "a", contentUpdatedAt: JAN }],
      `${BASE}/owner/repo/a`,
    );
    expect(entry?.lastModified).toEqual(new Date(JAN));
  });

  test("directory pages roll up to their newest child", () => {
    const rows: SitemapSkillRow[] = [
      { source: "owner/repo", skillId: "a", contentUpdatedAt: JAN },
      { source: "owner/repo", skillId: "b", contentUpdatedAt: FEB },
    ];
    expect(find(rows, `${BASE}/owner/repo`)?.lastModified).toEqual(
      new Date(FEB),
    );
    expect(find(rows, `${BASE}/owner`)?.lastModified).toEqual(new Date(FEB));
    // The home and curated pages are views over the whole catalog.
    expect(find(rows, BASE)?.lastModified).toEqual(new Date(FEB));
    expect(find(rows, `${BASE}/official`)?.lastModified).toEqual(new Date(FEB));
  });

  test("contentFetchedAt stands in when the file has never been seen to move", () => {
    // The common case: contentUpdatedAt is only written by a fetch that found
    // the hash changed, so most of the catalog has only contentFetchedAt.
    const entry = find(
      [{ source: "owner/repo", skillId: "a", contentFetchedAt: JAN }],
      `${BASE}/owner/repo/a`,
    );
    expect(entry?.lastModified).toEqual(new Date(JAN));
  });

  test("the fallback is refused where contentFetchedAt proves nothing", () => {
    // Each of these stamps contentFetchedAt without having read an unchanged
    // file, so honouring it would advertise a change that never happened.
    const cases: Array<[string, SitemapSkillRow, string]> = [
      [
        "well-known sources are re-fetched daily",
        { source: "open.feishu.cn", skillId: "a", contentFetchedAt: JAN },
        `${BASE}/site/open.feishu.cn/a`,
      ],
      [
        "the fetch is currently failing",
        {
          source: "owner/repo",
          skillId: "b",
          contentFetchedAt: JAN,
          hasContentFetchError: true,
        },
        `${BASE}/owner/repo/b`,
      ],
      [
        "there was never a SKILL.md URL to read",
        {
          source: "owner/repo",
          skillId: "c",
          contentFetchedAt: JAN,
          hasSkillMdUrl: false,
        },
        `${BASE}/owner/repo/c`,
      ],
    ];
    for (const [label, row, url] of cases) {
      const entry = find([row], url);
      expect(entry, label).toBeDefined();
      expect(entry?.lastModified, label).toBeUndefined();
    }
  });

  test("a real contentUpdatedAt still wins in all of those cases", () => {
    const entry = find(
      [
        {
          source: "open.feishu.cn",
          skillId: "a",
          contentUpdatedAt: JAN,
          contentFetchedAt: FEB,
          hasContentFetchError: true,
        },
      ],
      `${BASE}/site/open.feishu.cn/a`,
    );
    expect(entry?.lastModified).toEqual(new Date(JAN));
  });

  test("contentUpdatedAt wins over contentFetchedAt, even when older", () => {
    // Ordinary shape: fetched last week, last actually changed in January. The
    // page's content is January's.
    const entry = find(
      [
        {
          source: "owner/repo",
          skillId: "a",
          contentUpdatedAt: JAN,
          contentFetchedAt: FEB,
        },
      ],
      `${BASE}/owner/repo/a`,
    );
    expect(entry?.lastModified).toEqual(new Date(JAN));
  });

  test("a skill with neither timestamp is listed without a lastmod", () => {
    const entry = find(
      [{ source: "owner/repo", skillId: "a" }],
      `${BASE}/owner/repo/a`,
    );
    expect(entry).toBeDefined();
    expect(entry?.lastModified).toBeUndefined();
  });

  test("a missing timestamp doesn't drag its parents' rollup down", () => {
    const rows: SitemapSkillRow[] = [
      { source: "owner/repo", skillId: "a" },
      { source: "owner/repo", skillId: "b", contentUpdatedAt: JAN },
    ];
    expect(find(rows, `${BASE}/owner/repo`)?.lastModified).toEqual(
      new Date(JAN),
    );
  });

  test("the rollup compares the coalesced value, not the raw fields", () => {
    // Sibling b has no contentUpdatedAt at all, so the rollup has to fall back
    // to its fetch time — rolling up the raw field would report January and
    // tell a crawler the repo page is a month staler than it is.
    const rows: SitemapSkillRow[] = [
      { source: "owner/repo", skillId: "a", contentUpdatedAt: JAN },
      { source: "owner/repo", skillId: "b", contentFetchedAt: FEB },
    ];
    expect(find(rows, `${BASE}/owner/repo`)?.lastModified).toEqual(
      new Date(FEB),
    );
  });

  test("static pages carry no lastmod — their content is the deploy, not the catalog", () => {
    const rows: SitemapSkillRow[] = [
      { source: "owner/repo", skillId: "a", contentUpdatedAt: JAN },
    ];
    for (const path of ["/add", "/pricing", "/compare"]) {
      const entry = find(rows, `${BASE}${path}`);
      expect(entry).toBeDefined();
      expect(entry?.lastModified).toBeUndefined();
    }
  });
});

describe("agreement with robots.txt", () => {
  // Derived from src/server/robots.ts rather than hand-copied, so adding a disallow
  // rule there without teaching the sitemap about it fails here. The previous
  // version of this test duplicated the list and fed it only synthetic rows,
  // which is why it passed while the real build shipped 10 `/api/git*` URLs
  // that robots.txt forbids.
  const wildcardDisallows = (() => {
    const { rules } = robots();
    const list = Array.isArray(rules) ? rules : [rules];
    const wildcard = list.find((r) => r.userAgent === "*");
    const disallow = wildcard?.disallow ?? [];
    return Array.isArray(disallow) ? disallow : [disallow];
  })();

  // Google's matching rules: a prefix match where `*` is any run of characters
  // (slashes included) and a trailing `$` anchors the end of the URL.
  const blocks = (pattern: string, path: string) => {
    const anchored = pattern.endsWith("$");
    const body = (anchored ? pattern.slice(0, -1) : pattern)
      .split("*")
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*");
    return new RegExp(`^${body}${anchored ? "$" : ""}`).test(path);
  };
  const blocked = (path: string) =>
    wildcardDisallows.some((pattern) => blocks(pattern, path));

  test("every disallowed root segment is one the sitemap refuses to emit", () => {
    // Only the literal root prefixes name a segment. `/compare?` bans the query
    // form, not the page, and the `*` tab patterns are checked by URL below.
    const rootPrefixes = wildcardDisallows
      .filter((p) => !p.includes("?") && !p.includes("*"))
      .map((p) => p.replace(/\$$/, ""));
    expect(rootPrefixes.length).toBeGreaterThan(0);
    for (const prefix of rootPrefixes) {
      const segment = prefix.replace(/^\//, "").replace(/\/$/, "");
      expect(RESERVED_ROOT_SEGMENTS.has(segment)).toBe(true);
    }
  });

  test("skill tabs are blocked and Overviews are not, even one named like a tab", () => {
    // From the route list itself, so a new tab is tested without editing this.
    const tabs = SKILL_TAB_IDS.filter((tab) => tab !== "overview");
    expect(tabs.length).toBeGreaterThan(0);
    for (const tab of tabs) {
      expect(blocked(`/owner/repo/my-skill/${tab}`)).toBe(true);
      expect(blocked(`/site/open.feishu.cn/my-skill/${tab}`)).toBe(true);
      // The catalog really has skills with the id `security`.
      expect(blocked(`/owner/repo/${tab}`)).toBe(false);
      expect(blocked(`/site/open.feishu.cn/${tab}`)).toBe(false);
      expect(blocked(`/owner/repo/${tab}-helper`)).toBe(false);
    }
    expect(blocked("/owner/repo/my-skill")).toBe(false);
    expect(blocked("/owner")).toBe(false);
    expect(blocked("/owner/repo")).toBe(false);
  });

  test("a real colliding org (there is one named `api`) is dropped", () => {
    const result = urls([
      { source: "api/git", skillId: "agent-memory" },
      { source: "owner/repo", skillId: "fine" },
    ]);
    expect(result.some((u) => u.includes("/api"))).toBe(false);
    expect(result).toContain(`${BASE}/owner/repo/fine`);
  });

  test("nothing disallowed is listed, and no entry carries a query string", () => {
    const result = urls([
      { source: "owner/repo", skillId: "a" },
      { source: "open.feishu.cn", skillId: "b" },
      { source: "dev/tools", skillId: "c" },
      { source: "settings/x", skillId: "d" },
      { source: "owner/repo", skillId: "security" },
    ]);
    expect(result).toContain(`${BASE}/owner/repo/security`);
    for (const url of result) {
      const path = url.slice(BASE.length);
      expect(blocked(path)).toBe(false);
      expect(path).not.toContain("?");
    }
  });
});

describe("empty catalog", () => {
  test("still lists the static pages, with no catalog lastmod", () => {
    const result = buildSitemapEntries([], BASE);
    // The 28 category pages are derived from CATEGORY_KEYS in the builder, so
    // they are derived here too. Listing them literally would make adding a
    // category a two-file edit whose second half is only discovered by a red
    // test, which is the thing the builder deriving them already avoids.
    expect(result.map((e) => e.url)).toEqual([
      BASE,
      `${BASE}/official`,
      `${BASE}/skills`,
      ...CATEGORY_KEYS.map((key) => `${BASE}${categoryHref(key)}`),
      `${BASE}/add`,
      `${BASE}/pricing`,
      `${BASE}/compare`,
      `${BASE}/privacy`,
      `${BASE}/terms`,
    ]);
    expect(result.every((e) => e.lastModified === undefined)).toBe(true);
  });
});

describe("split into files", () => {
  const inFile = (source: string) =>
    SITEMAP_FILES.findIndex(
      (f) =>
        f.kind === "catalog" &&
        (f.fromSource === undefined || source >= f.fromSource) &&
        (f.toSource === undefined || source < f.toSource),
    );

  test("file 0 is the site's pages and the catalog files cover every source once", () => {
    expect(SITEMAP_FILES[0]).toEqual({ kind: "site" });
    const catalog = SITEMAP_FILES.slice(1);
    expect(catalog.every((f) => f.kind === "catalog")).toBe(true);
    // Open at both ends, and each file starts where the previous one stopped,
    // so no source falls between two files or lands in both.
    expect(catalog[0]).toMatchObject({ fromSource: undefined });
    expect(catalog.at(-1)).toMatchObject({ toSource: undefined });
    for (let i = 1; i < catalog.length; i++) {
      const prev = catalog[i - 1];
      const cur = catalog[i];
      if (prev.kind !== "catalog" || cur.kind !== "catalog") throw new Error();
      expect(cur.fromSource).toBe(prev.toSource);
    }
    expect([...SITEMAP_SOURCE_SPLITS]).toEqual(
      [...SITEMAP_SOURCE_SPLITS].sort(),
    );
  });

  test("an org's sources never straddle a split point", () => {
    // A split point with no `/` can't fall between `org/a` and `org/z`.
    for (const split of SITEMAP_SOURCE_SPLITS) {
      expect(split).not.toContain("/");
    }
    for (const org of ["a", "az", "b", "bz", "e", "sz", "0day", "zzz"]) {
      expect(inFile(`${org}/aaa`)).toBe(inFile(`${org}/zzz`));
      expect(inFile(`${org}/aaa`)).toBeGreaterThan(0);
    }
  });

  test("a catalog file leaves the site's pages to file 0", () => {
    const result = buildSitemapEntries(
      [{ source: "owner/repo", skillId: "a" }],
      BASE,
      { sitePages: false },
    ).map((e) => e.url);
    expect(result).toEqual([
      `${BASE}/owner`,
      `${BASE}/owner/repo`,
      `${BASE}/owner/repo/a`,
    ]);
  });
});

describe("sitemap file routes", () => {
  test("every file in SITEMAP_FILES has a route that serves it, and no extra ones exist", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    // TanStack file routes: src/routes/(meta)/sitemap-<id>[.]xml.ts.
    const routesDir = "src/routes/(meta)";
    const files = readdirSync(routesDir).filter((f) =>
      /^sitemap-\d+\[\.\]xml\.ts$/.test(f),
    );
    expect(files.sort()).toEqual(
      SITEMAP_FILES.map((_, id) => `sitemap-${id}[.]xml.ts`).sort(),
    );
    // Each route must serve its own id, not a copy-pasted neighbour's.
    for (const file of files) {
      const id = file.match(/\d+/)![0];
      const source = readFileSync(`${routesDir}/${file}`, "utf8");
      expect(source).toContain(`"/(meta)/sitemap-${id}.xml"`);
      expect(source).toContain(`sitemapFile(${id})`);
    }
  });

  test("the XML escapes special characters in URLs", async () => {
    const { toUrlsetXml } = await import("../lib/sitemap-files");
    const xml = toUrlsetXml([
      { url: `${BASE}/a?b=1&c=<2>`, lastModified: new Date(JAN) },
    ]);
    expect(xml).toContain(
      `<loc>${BASE}/a?b=1&amp;c=&lt;2&gt;</loc><lastmod>2026-01-01T00:00:00.000Z</lastmod>`,
    );
  });
});

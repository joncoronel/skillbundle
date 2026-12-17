import { describe, expect, it } from "vitest";
import { codeKey } from "../src/lib/highlight-markdown-code";
import { highlightMarkdownHtml } from "../src/server/highlight-html";

// The highlighted strings reach the page through dangerouslySetInnerHTML,
// and SKILL.md is third-party text, so the code inside a fence must come out
// escaped. See the safety note in src/server/highlight-html.ts.

const HOSTILE = `<script>alert("x")</script><img src=x onerror="alert('y')">&amp;`;

function fence(language: string, code: string) {
  return "```" + language + "\n" + code + "\n```";
}

describe("highlightMarkdownHtml", () => {
  it.each(["html", "text", "no-such-language"])(
    "escapes markup inside a %s fence",
    async (language) => {
      const md = `# Title\n\n${fence(language, HOSTILE)}\n`;
      const result = await highlightMarkdownHtml(md);
      // An unknown language is highlighted as text but keyed as written.
      const html = result[codeKey(language, HOSTILE)];
      expect(html).toBeDefined();
      // Every tag is Shiki's own, and none carries an event handler: the
      // input's tags survive only as escaped text.
      const tags = html.match(/<[^>]*>/g) ?? [];
      for (const tag of tags) {
        expect(tag).toMatch(/^<\/?(pre|code|span)[\s>]/);
        expect(tag).not.toMatch(/\son\w+=/i);
      }
      expect(html).toContain("&#x3C;");
      // The literal "&amp;" in the code is escaped again, not decoded.
      expect(html).toContain("&#x26;amp;");
    },
  );

  it("returns one Shiki block per fence, keyed by codeKey", async () => {
    const md = `${fence("ts", "const a = 1;")}\n\n${fence("bash", "echo hi")}`;
    const result = await highlightMarkdownHtml(md);
    expect(Object.keys(result)).toEqual([
      codeKey("ts", "const a = 1;"),
      codeKey("bash", "echo hi"),
    ]);
    const ts = result[codeKey("ts", "const a = 1;")];
    expect(ts).toMatch(/^<pre class="shiki/);
    expect(ts).toContain('<span class="line">');
    // The background transformer strips Shiki's inline pre/code background.
    expect(ts).not.toMatch(/<pre[^>]*style=/);
  });

  it("returns an empty map for markdown without fences", async () => {
    expect(await highlightMarkdownHtml("just text")).toEqual({});
  });
});

import { describe, expect, it } from "vitest";
import { codeKey } from "../src/lib/code-key";
import {
  codeBlocks,
  highlightMarkdownHtml,
} from "../src/server/highlight-html";

// The safety note in src/server/highlight-html.ts: fence code must come out escaped.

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

  // Keys must match what the page's renderer sees, or a block renders
  // unhighlighted. The regex this replaced missed every case below.
  it("finds code blocks the way the markdown renderer does", async () => {
    const md = [
      "1. **In a list**",
      "   ```python",
      "   def f():",
      "       return 1",
      "   ```",
      "",
      "~~~bash",
      "echo tilde",
      "~~~",
      "",
      "````md",
      "```js",
      "nested()",
      "```",
      "````",
      "",
      "    indented = True",
      "",
      "```",
      "no language",
      "```",
    ].join("\n");
    const result = await highlightMarkdownHtml(md);
    expect(Object.keys(result)).toEqual([
      // The list indent is stripped, as the renderer strips it.
      codeKey("python", "def f():\n    return 1"),
      codeKey("bash", "echo tilde"),
      codeKey("md", "```js\nnested()\n```"),
      codeKey("text", "indented = True"),
      codeKey("text", "no language"),
    ]);
  });

  it("keys CRLF files and footnote blocks as the renderer does", async () => {
    // The renderer reads \n line endings and GFM; footnote bodies are GFM.
    const crlf = "```ts\r\nconst a = 1;\r\nconst b = 2;\r\n```\r\n";
    const footnote =
      "Text[^1]\n\n[^1]: Note\n\n    ```sh\n    echo hi\n    ```\n";
    const result = await highlightMarkdownHtml(`${crlf}\n${footnote}`);
    expect(Object.keys(result)).toEqual([
      codeKey("ts", "const a = 1;\nconst b = 2;"),
      codeKey("sh", "echo hi"),
    ]);
  });

  // Checked on codeBlocks, not the result: Object.fromEntries would drop the
  // duplicate key either way, so only the block list shows Shiki runs once.
  it("lists identical blocks once, so each is highlighted once", () => {
    const md = `${fence("ts", "x()")}\n\n${fence("ts", "x()")}\n\n${fence("sh", "x()")}`;
    expect([...codeBlocks(md).keys()]).toEqual([
      codeKey("ts", "x()"),
      codeKey("sh", "x()"),
    ]);
  });

  it("returns an empty map for markdown without fences", async () => {
    expect(await highlightMarkdownHtml("just text")).toEqual({});
  });
});

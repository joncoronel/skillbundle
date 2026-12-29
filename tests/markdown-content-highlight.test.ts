import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarkdownContent } from "../src/components/markdown-content";
import { highlightMarkdownHtml } from "../src/server/highlight-html";

// End to end: the server's keys must match what the page renders, or a block
// has no highlighting in the server's HTML and only gets it later, in the browser.
async function render(md: string) {
  const preHighlighted = await highlightMarkdownHtml(md);
  return renderToString(
    // children goes as the third argument (react/no-children-prop), so the
    // props object alone lacks the required field.
    createElement(
      MarkdownContent,
      { preHighlighted } as Parameters<typeof MarkdownContent>[0],
      md,
    ),
  );
}

const count = (html: string, s: string) => html.split(s).length - 1;

describe("MarkdownContent with server-highlighted code", () => {
  it.each([
    ["LF", "\n"],
    ["CRLF", "\r\n"],
  ])("pre-highlights every block in a %s file", async (_, eol) => {
    const md = [
      "# Title",
      "",
      "```ts",
      "const a = 1;",
      "```",
      "",
      "1. In a list",
      "   ```python",
      "   def f():",
      "       return 1",
      "   ```",
    ].join(eol);
    const html = await render(md);
    expect(count(html, 'data-slot="code-block-code"')).toBe(2);
    expect(count(html, '<pre class="shiki')).toBe(2);
  });
});

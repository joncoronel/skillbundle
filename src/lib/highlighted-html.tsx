import type { PreHighlightedCode } from "@/lib/highlight-markdown-code";
import type { PreHighlightedHtml } from "../server/highlight-html";

/**
 * Turns the server's highlighted HTML strings into the map SkillDocument
 * expects. Each string is Shiki's own `<pre><code>` output, so it goes inside
 * CodeBlockCode as is; `display: contents` keeps the wrapper out of the
 * layout. Only Shiki output may come through here: see the safety note in
 * src/server/highlight-html.ts.
 */
export function htmlToPreHighlighted(
  html: PreHighlightedHtml | undefined,
): PreHighlightedCode | undefined {
  if (!html) return undefined;
  return Object.fromEntries(
    Object.entries(html).map(([key, markup]) => [
      key,
      <div
        key={key}
        className="contents"
        dangerouslySetInnerHTML={{ __html: markup }}
      />,
    ]),
  );
}

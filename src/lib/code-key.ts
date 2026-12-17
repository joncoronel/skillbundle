/**
 * One code block as Shiki highlighted it on the server: HTML that the page
 * injects as is. The brand means only `toHtml` in src/server/highlight-html.ts
 * can make one; read the safety note there before adding another source.
 */
export type HighlightedHtml = string & { readonly __shikiHtml: true };

/** A SKILL.md's highlighted code blocks, keyed by `codeKey`. */
export type PreHighlightedCode = Record<string, HighlightedHtml>;

/**
 * Line endings as both sides read the markdown: the server when it keys code
 * blocks (src/server/highlight-html.ts) and MarkdownContent when it renders
 * them. A CRLF file would otherwise key every block differently on each side.
 */
export function normalizeNewlines(markdown: string): string {
  return markdown.replace(/\r\n?/g, "\n");
}

/** Matches a fence on the server to the same fence in the rendered markdown. */
export function codeKey(language: string, code: string): string {
  return `${language}\n---\n${code}`;
}

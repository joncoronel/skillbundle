/**
 * One code block as Shiki highlighted it on the server: HTML that the page
 * injects as is. The brand means only `toHtml` in src/server/highlight-html.ts
 * can make one; read the safety note there before adding another source.
 */
export type HighlightedHtml = string & { readonly __shikiHtml: true };

/** A SKILL.md's highlighted code blocks, keyed by `codeKey`. */
export type PreHighlightedCode = Record<string, HighlightedHtml>;

/** Matches a fence on the server to the same fence in the rendered markdown. */
export function codeKey(language: string, code: string): string {
  return `${language}\n---\n${code}`;
}

import type { ReactElement } from "react";

/**
 * Pre-highlighted code blocks, keyed by `codeKey`, as the code block
 * component's `initial` element. The server builds them as HTML strings
 * (src/server/highlight-html.ts) and src/lib/highlighted-html.tsx wraps each
 * one in an element.
 */
export type PreHighlightedCode = Record<string, ReactElement>;

/** Matches a fence on the server to the same fence in the rendered markdown. */
export function codeKey(language: string, code: string): string {
  return `${language}\n---\n${code}`;
}

import type { ShikiTransformer } from "shiki/core";
import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { bundledLanguages } from "shiki/langs";
import { codeKey } from "@/lib/highlight-markdown-code";

// The SKILL.md's code blocks, highlighted on the server as HTML strings, one
// per block. The browser renders each string as is (src/lib/highlighted-html.tsx).
//
// Strings, not a HAST tree: a Start server function's result has to be
// serialisable, and until Dec 2026 this returned HAST (one object per element,
// token and attribute), which the browser turned back into React elements.
// Packing that tree into the page and rendering it cost about 90 ms of CPU per
// Overview render, measured locally: ~238 ms with it against ~145 ms with
// highlighting off. Shiki itself was ~9 ms of that. A page carried up to
// 870 KB of it. A string packs in one step and renders without React.
//
// Same themes and transformers as
// src/components/ui/cubby-ui/code-block/lib/shiki-shared.ts, which is vendored
// and so not edited here.
//
// The strings go into the page with dangerouslySetInnerHTML, and SKILL.md is
// third-party text. That is safe only because every string comes from Shiki,
// which escapes the code it is given: the themes add colours and the
// transformers below add nothing from the input. Never put markdown or any
// other text into this map that Shiki did not produce
// (tests/highlight-html.test.ts checks the escaping).

export type PreHighlightedHtml = Record<string, string>;

const highlighter = createHighlighterCore({
  themes: [
    import("shiki/themes/github-light.mjs"),
    import("shiki/themes/github-dark.mjs"),
  ],
  langs: [],
  engine: createJavaScriptRegexEngine(),
});

const PLAINTEXT = new Set(["text", "txt", "plaintext", "plain", "ansi"]);

const TRANSFORMERS: ShikiTransformer[] = [
  {
    name: "remove-background",
    pre(node) {
      delete node.properties.style;
    },
    code(node) {
      delete node.properties.style;
    },
  },
  {
    name: "fix-empty-lines",
    line(node) {
      if (!node.children || node.children.length === 0) {
        node.children = [{ type: "text", value: " " }];
      }
    },
  },
];

async function toHtml(code: string, requested: string): Promise<string> {
  const instance = await highlighter;
  let lang = requested;
  if (!PLAINTEXT.has(lang)) {
    const load = bundledLanguages[lang as keyof typeof bundledLanguages];
    if (!load) {
      lang = "text";
    } else if (!instance.getLoadedLanguages().includes(lang)) {
      await instance.loadLanguage((await load()).default);
    }
  }
  return instance.codeToHtml(code, {
    lang,
    themes: { light: "github-light", dark: "github-dark" },
    defaultColor: "light-dark()",
    transformers: TRANSFORMERS,
  });
}

const FENCE_REGEX = /```([\w+-]+)?[ \t]*\n([\s\S]*?)\n```/g;

export async function highlightMarkdownHtml(
  markdown: string,
): Promise<PreHighlightedHtml> {
  const fences = [...markdown.matchAll(FENCE_REGEX)].map((m) => ({
    language: m[1] ?? "text",
    code: m[2],
  }));
  const entries = await Promise.all(
    fences.map(async ({ language, code }) => {
      let html: string;
      try {
        html = await toHtml(code, language);
      } catch {
        html = await toHtml(code, "text");
      }
      return [codeKey(language, code), html] as const;
    }),
  );
  return Object.fromEntries(entries);
}

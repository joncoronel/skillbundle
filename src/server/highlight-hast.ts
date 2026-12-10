import type { Root } from "hast";
import type { ShikiTransformer } from "shiki/core";
import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { bundledLanguages } from "shiki/langs";
import { codeKey } from "@/lib/highlight-markdown-code";

// src/lib/highlight-markdown-code.ts, but returning HAST instead of React
// elements. A Start server function's result has to be serialisable, and a
// React element is not, so the browser turns this back into elements
// (src/lib/hast-to-react.ts). Same themes and transformers as
// src/components/ui/cubby-ui/code-block/lib/shiki-shared.ts, which is vendored and
// so not edited here.

export type PreHighlightedHast = Record<string, Root>;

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

async function toHast(code: string, requested: string): Promise<Root> {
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
  return instance.codeToHast(code, {
    lang,
    themes: { light: "github-light", dark: "github-dark" },
    defaultColor: "light-dark()",
    transformers: TRANSFORMERS,
  });
}

const FENCE_REGEX = /```([\w+-]+)?[ \t]*\n([\s\S]*?)\n```/g;

export async function highlightMarkdownHast(
  markdown: string,
): Promise<PreHighlightedHast> {
  const fences = [...markdown.matchAll(FENCE_REGEX)].map((m) => ({
    language: m[1] ?? "text",
    code: m[2],
  }));
  const entries = await Promise.all(
    fences.map(async ({ language, code }) => {
      let hast: Root;
      try {
        hast = await toHast(code, language);
      } catch {
        hast = await toHast(code, "text");
      }
      return [codeKey(language, code), hast] as const;
    }),
  );
  return Object.fromEntries(entries);
}

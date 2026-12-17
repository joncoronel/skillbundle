import "@tanstack/react-start/server-only";
import type { ShikiTransformer } from "shiki/core";
import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { bundledLanguages } from "shiki/langs";
import { fromMarkdown } from "mdast-util-from-markdown";
import {
  codeKey,
  type HighlightedHtml,
  type PreHighlightedCode,
} from "@/lib/code-key";

// The SKILL.md's code blocks, highlighted on the server as one HTML string per
// block, which src/components/markdown-content.tsx injects as is. Strings, not
// HAST: why, with the measurements, is in docs/architecture.md.
//
// Same themes and transformers as
// src/components/ui/cubby-ui/code-block/lib/shiki-shared.ts, which is vendored
// and so not edited here.
//
// Safety: SKILL.md is third-party text and these strings go into the page
// unescaped. That is safe only because Shiki made them and escapes the code it
// is given; the themes add colours and the transformers below add nothing from
// the input. Only `toHtml` creates a HighlightedHtml. Never let markdown or any
// other text into the map (tests/highlight-html.test.ts checks the escaping).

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

async function toHtml(
  code: string,
  requested: string,
): Promise<HighlightedHtml> {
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
  const html = instance.codeToHtml(code, {
    lang,
    themes: { light: "github-light", dark: "github-dark" },
    defaultColor: "light-dark()",
    transformers: TRANSFORMERS,
  });
  return html as HighlightedHtml;
}

type MdNode = {
  type: string;
  lang?: string | null;
  value?: string;
  children?: MdNode[];
};

/**
 * Every code block in the document, as the page's markdown renderer
 * (Streamdown, on the same micromark parser) will see it: its language, or
 * "text", and its code. A regex over the raw markdown used to do this and
 * missed fences indented inside lists, whose closing fence is indented too;
 * those blocks rendered unhighlighted, because the browser-side fallback in
 * the vendored code block can't load a grammar.
 */
function codeBlocks(markdown: string) {
  const blocks: Array<{ language: string; code: string }> = [];
  const walk = (node: MdNode) => {
    if (node.type === "code") {
      blocks.push({ language: node.lang || "text", code: node.value ?? "" });
    }
    node.children?.forEach(walk);
  };
  walk(fromMarkdown(markdown) as MdNode);
  return blocks;
}

export async function highlightMarkdownHtml(
  markdown: string,
): Promise<PreHighlightedCode> {
  const fences = codeBlocks(markdown);
  const entries = await Promise.all(
    fences.map(async ({ language, code }) => {
      let html: HighlightedHtml;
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

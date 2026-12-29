import "@tanstack/react-start/server-only";
import type { ShikiTransformer } from "shiki/core";
import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { bundledLanguages } from "shiki/langs";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import {
  codeKey,
  normalizeNewlines,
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
 * (Streamdown: micromark with GFM, after normalizeNewlines) will see it: its
 * language, or "text", and its code. A regex over the raw markdown used to do
 * this and missed fences indented inside lists, whose closing fence is
 * indented too; those blocks rendered unhighlighted, because the browser-side
 * fallback in the vendored code block could not load a grammar then.
 */
export function codeBlocks(markdown: string) {
  const tree: MdNode = fromMarkdown(normalizeNewlines(markdown), {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  const blocks = new Map<string, { language: string; code: string }>();
  const walk = (node: MdNode) => {
    if (node.type === "code") {
      const language = node.lang || "text";
      const code = node.value ?? "";
      blocks.set(codeKey(language, code), { language, code });
    }
    node.children?.forEach(walk);
  };
  walk(tree);
  return blocks;
}

export async function highlightMarkdownHtml(
  markdown: string,
): Promise<PreHighlightedCode> {
  const entries = await Promise.all(
    [...codeBlocks(markdown)].map(async ([key, { language, code }]) => {
      let html: HighlightedHtml;
      try {
        html = await toHtml(code, language);
      } catch {
        html = await toHtml(code, "text");
      }
      return [key, html] as const;
    }),
  );
  return Object.fromEntries(entries);
}

import { Fragment, type ReactElement } from "react";
import { jsx, jsxs } from "react/jsx-runtime";
import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import type { PreHighlightedCode } from "@/lib/highlight-markdown-code";
import type { PreHighlightedHast } from "../server/highlight-hast";

/** Turns server-highlighted HAST back into the map SkillDocument expects. */
export function hastToPreHighlighted(
  hast: PreHighlightedHast | undefined,
): PreHighlightedCode | undefined {
  if (!hast) return undefined;
  return Object.fromEntries(
    Object.entries(hast).map(([key, root]) => [
      key,
      toJsxRuntime(root, { Fragment, jsx, jsxs }) as ReactElement,
    ]),
  );
}

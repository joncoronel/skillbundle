/**
 * The diff viewer. In a file of its own so it loads only when a diff is asked for
 * (src/components/file-history.tsx): `@pierre/diffs` brings all of Shiki with it.
 */

import { useMemo, type CSSProperties } from "react";
import { useTheme } from "next-themes";
import { useQuery } from "@tanstack/react-query";
import { parseDiffFromFile } from "@pierre/diffs";
import { CodeView } from "@pierre/diffs/react";
import {
  versionDiffQueryOptions,
  type DiffPair,
} from "./skill-history-diff-query";

import { LiveStatus } from "@/components/ui/live-status";
import { Spinner } from "@/components/ui/spinner";
import { plural } from "@/lib/utils";

/**
 * Shiki themes match the app's own code blocks (see
 * code-block/lib/shiki-shared), so a diff and a fenced block on the same page
 * are the same material rather than two vendors' idea of syntax colour.
 *
 * `diffIndicators: "classic"` is an accessibility requirement, not a taste call:
 * it puts +/- marks in the gutter so additions and removals are distinguishable
 * without relying on the red/green wash. PRODUCT.md commits to colour never
 * being the sole indicator of state, and a diff is the easiest place to break
 * that promise.
 */
const DIFF_OPTIONS = {
  theme: { light: "github-light", dark: "github-dark" },
  diffStyle: "unified",
  diffIndicators: "classic",
  /**
   * Wrap long lines rather than scrolling them horizontally.
   *
   * This is forced, not preferred. CodeView's horizontal scroller is a `<code>`
   * element inside its shadow root, while the vertical scroll has to live on a
   * container out here (the library gives no way to cap its height internally).
   * Two scrollers on two layers means the horizontal bar sits inside the
   * vertically-scrolled content and slides out of sight the moment you scroll
   * up. Measured, not assumed: with `overflow: "scroll"` the light-DOM container
   * reports y-scroll only and the shadow `<code>` reports x-scroll only, and no
   * placement of the height cap merges them — including putting
   * `max-h-96 overflow-auto` directly on CodeView, which was tried.
   *
   * Wrapping deletes the horizontal axis, so one scroller remains.
   *
   * The cost is real and worth naming: a wrapped line occupies several rows
   * under one line number, and fenced code or shell commands inside a SKILL.md
   * lose their alignment. It lands acceptably here only because a SKILL.md is
   * prose-dominant — its longest lines are description sentences, where wrapping
   * beats clipping "…for risky package" mid-thought. If this ever hosts
   * code-dominant files, revisit it as a user-facing wrap toggle rather than
   * flipping the default back.
   */
  overflow: "wrap",
  disableFileHeader: true,
  lineDiffType: "word",
  /** Our own colours. The theme sets its background from inside the shadow root, and
   *  only `unsafeCSS` outranks that. */
  unsafeCSS: [
    ":host {",
    "  --diffs-dark-bg: var(--card);",
    "  --diffs-light-bg: var(--card);",
    "  --diffs-bg-separator: var(--secondary);",
    "}",
  ].join("\n"),
} as const;

/**
 * Typography for the diff's shadow DOM.
 *
 * The renderer draws into a shadow root, so app CSS cannot reach it — but custom
 * properties DO inherit across the boundary, and the library reads these. Type
 * values are lifted verbatim from the app's code block (`font-mono
 * text-[.8125rem] leading-normal`).
 *
 * Only typography lives here. The surface colours have to go through
 * `unsafeCSS` in DIFF_OPTIONS instead — see the note there on why `--diffs-bg`
 * and `disableBackground` are both dead ends.
 */
const DIFF_SURFACE_VARS = {
  "--diffs-font-family": "var(--font-google-sans-code)",
  "--diffs-font-size": "0.8125rem",
  "--diffs-line-height": "1.5",
} as CSSProperties;

/**
 * Resolve the diff's light/dark against the APP's theme rather than the OS.
 *
 * The library's default (`themeType: "system"`) reads `prefers-color-scheme`,
 * but this app drives its own theme through next-themes and ships a manual
 * switcher. Left on the default, someone who sets the app to light while their
 * OS is dark gets a dark diff embedded in a light page.
 *
 * Falls back to "system" until next-themes has mounted, which is its documented
 * hydration behaviour — `resolvedTheme` is undefined on the first client render.
 */
function useDiffOptions() {
  const { resolvedTheme } = useTheme();
  return useMemo(
    () => ({
      ...DIFF_OPTIONS,
      themeType:
        resolvedTheme === "dark"
          ? ("dark" as const)
          : resolvedTheme === "light"
            ? ("light" as const)
            : ("system" as const),
    }),
    [resolvedTheme],
  );
}
/** What an edit came to, in a few words. An edited line is one added and one removed.
 *  Plenty of edits only raise the version, and that's worth telling from a real one. */
export function changeInWords(before: string, after: string): string {
  const withoutVersion = (file: string) =>
    file.replace(/^\s*version:.*$/m, "").trim();
  if (withoutVersion(before) === withoutVersion(after))
    return "Version number only";
  const { hunks } = parseDiffFromFile(
    { name: "SKILL.md", contents: before },
    { name: "SKILL.md", contents: after },
  );
  const added = hunks.reduce((n, h) => n + h.additionLines, 0);
  const removed = hunks.reduce((n, h) => n + h.deletionLines, 0);
  if (!added) return `${plural(removed, "line")} removed`;
  return `${plural(added, "line")} added${removed ? `, ${removed} removed` : ""}`;
}

/**
 * Fetches both versions' raw SKILL.md straight from storage and hands the two
 * strings to the renderer, which computes the diff client-side.
 *
 * Each file has its own address by hash (src/routes/api/skill-file.$hash.ts), so repeat
 * views come from the cache.
 *
 * `from` is always the OLDER side. See the `pair` comment in HistoryRow.
 */
export function VersionDiff({ from, to }: DiffPair) {
  // Before the early returns below — hooks cannot be conditional.
  const diffOptions = useDiffOptions();
  // Fetched before this mounts, so it is there at once (file-history.tsx).
  const { data, isPending, isError } = useQuery(
    versionDiffQueryOptions({ from, to }),
  );

  // Memoised, and above the early returns. `data` is frozen (staleTime and
  // gcTime are both Infinity), so the diff is a pure function of two immutable
  // strings — but computed in the render body it re-ran on every parent render:
  // opening or closing a row, changing the comparison range, and every theme
  // flip. Each run is a word-level diff
  // over two SKILL.md files, tens of KB, synchronously on the main thread — and
  // because both this and the `items` array below were new identities each
  // time, CodeView re-entered its highlight pipeline too, also on the main
  // thread (`disableWorkerPool`).
  const fileDiff = useMemo(
    () =>
      data
        ? parseDiffFromFile(
            { name: "SKILL.md", contents: data.before },
            { name: "SKILL.md", contents: data.after },
          )
        : null,
    [data],
  );
  const items = useMemo(
    () =>
      fileDiff
        ? [
            {
              id: `${from.versionId}:${to.versionId}`,
              type: "diff" as const,
              fileDiff,
            },
          ]
        : [],
    [fileDiff, from.versionId, to.versionId],
  );

  /**
   * One ternary under a fragment, not three early returns: `LiveStatus` needs a
   * stable position in the tree, and three returns put it under three different
   * parent types, remounting it on every transition.
   *
   * Its pending branch is empty on purpose. This component mounts when the
   * panel opens, so whatever the region holds on that first render is silent
   * anyway, and "Loading diff" there only duplicated the visible block. The
   * trigger carries `aria-busy` for the wait; this region owns the outcome.
   */
  return (
    <>
      <LiveStatus>
        {isPending
          ? ""
          : isError || !data || !fileDiff
            ? "The diff could not be loaded"
            : "Diff ready"}
      </LiveStatus>
      {isPending ? (
        <div className="flex items-center gap-3 py-4 text-sm text-muted-foreground">
          <Spinner size="xs" />
          Loading diff
        </div>
      ) : isError || !data || !fileDiff ? (
        <p className="py-4 text-sm text-muted-foreground">
          This version&apos;s file could not be loaded, so there is no diff to
          show. The change itself is still recorded above.
        </p>
      ) : (
        <div className="w-full" style={DIFF_SURFACE_VARS}>
          {/* CodeView rather than MultiFileDiff, on the library's own advice: the
              lower-level components hand virtualization to the caller and blank when
              nothing supplies a render window, which is exactly what they did here —
              container mounted, stylesheet attached, <pre> with zero rows and no
              console error. CodeView owns its rendering surface. */}
          {/* The height cap and the scroll have to be on one element, or opening a folded
              part pushes lines out of reach. */}
          <div className="overflow-hidden rounded-xl bg-card">
            <div className="max-h-[26rem] overflow-y-auto">
              {/* `items` is memoised alongside the diff — see above. A fresh array
                  literal here re-entered the highlight pipeline on every render even
                  when the diff itself was unchanged. */}
              <CodeView items={items} options={diffOptions} disableWorkerPool />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

import "@tanstack/react-start/server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Fonts for `ImageResponse`. Satori needs the raw font bytes (ttf/otf/woff —
 * NOT woff2), so the brand faces are committed uncompressed under `assets/og/`:
 *   - Open Runde (400/500/600/700) — body + headings, the app's own sans.
 *   - Geist Mono (400) — machine strings.
 *
 * The sans is the app's face. It could not be while the app ran on SN Pro,
 * which is vendored only as a VARIABLE woff2; Open Runde ships static
 * instances, so `scripts/build-open-runde.py` cuts these straight from the
 * upstream release. Regenerate them with that script, not by hand.
 *
 * 700 is here although no reader downloads it: these bytes are used
 * server-side only, so the weight costs a card nothing. Satori has no
 * font-matching fallback: a weight it cannot find is substituted, not
 * synthesised, so every weight a template names has to be in this array.
 *
 * The card sizes in `templates.tsx` carried over from Geist untouched. Geist
 * and Open Runde measured within 2% on x-height and equal on average advance
 * at the swap, but Geist is deleted, so that is history rather than something
 * you can re-derive here. What holds the cards now is `Title`: it is
 * `nowrap` + `overflow: hidden` + `textOverflow: ellipsis`, so a name too wide
 * for the 1056px content box ellipsizes instead of clipping. Re-check by
 * rendering a long id, not by trusting the numbers above.
 *
 * The mono half stays on Geist Mono. The app loads Google Sans Code from
 * Google Fonts as woff2, so matching it here needs a source these files do
 * not have.
 *
 * In the Worker this file is never loaded: the `ogFonts` plugin in
 * vite.config.mts swaps every `./fonts` import under lib/og/ for
 * src/shims/og-fonts.ts, which bundles the same files (a Worker has no disk
 * to read them from). Keep the two exports' shapes in step.
 *
 * The reads here are kicked off once at module load (not on first render),
 * and the single shared promise is reused across every render in the
 * process.
 */
type OgFont = {
  name: string;
  data: ArrayBuffer | Buffer;
  weight: 400 | 500 | 600 | 700;
  style: "normal";
};

const assetPath = (file: string) => join(process.cwd(), "assets", "og", file);

const fontsPromise: Promise<OgFont[]> = (async () => {
  const [regular, medium, semibold, bold, mono] = await Promise.all([
    readFile(assetPath("OpenRunde-Regular.otf")),
    readFile(assetPath("OpenRunde-Medium.otf")),
    readFile(assetPath("OpenRunde-Semibold.otf")),
    readFile(assetPath("OpenRunde-Bold.otf")),
    readFile(assetPath("GeistMono-Regular.ttf")),
  ]);
  return [
    { name: "Open Runde", data: regular, weight: 400, style: "normal" },
    { name: "Open Runde", data: medium, weight: 500, style: "normal" },
    { name: "Open Runde", data: semibold, weight: 600, style: "normal" },
    { name: "Open Runde", data: bold, weight: 700, style: "normal" },
    { name: "Geist Mono", data: mono, weight: 400, style: "normal" },
  ];
})();

export function loadOgFonts(): Promise<OgFont[]> {
  return fontsPromise;
}

/** Font family stacks for use in inline styles. */
export const FONT = {
  sans: "Open Runde",
  mono: "Geist Mono",
} as const;

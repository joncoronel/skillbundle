import "@tanstack/react-start/server-only";
import regularUrl from "@/assets/og/OpenRunde-Regular.otf?inline";
import mediumUrl from "@/assets/og/OpenRunde-Medium.otf?inline";
import semiboldUrl from "@/assets/og/OpenRunde-Semibold.otf?inline";
import boldUrl from "@/assets/og/OpenRunde-Bold.otf?inline";
import monoUrl from "@/assets/og/GeistMono-Regular.ttf?inline";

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
 * The mono half stays on Geist Mono. The app's Google Sans Code is a woff2
 * (src/fonts/), which Satori can't read, so matching it here needs a ttf or
 * otf these files do not have.
 *
 * A Worker has no disk, so the files are bundled into it as base64
 * (`?inline`) and decoded on the first OG render of an isolate, not at
 * startup, so other requests don't pay for it. (Until Dec 2026 this file read
 * them from disk for Next, and a Vite plugin swapped in a bundled copy.)
 */
type OgFont = {
  name: string;
  data: ArrayBuffer;
  weight: 400 | 500 | 600 | 700;
  style: "normal";
};

function decode(dataUrl: string): ArrayBuffer {
  const bytes = Uint8Array.from(
    atob(dataUrl.slice(dataUrl.indexOf(",") + 1)),
    (c) => c.charCodeAt(0),
  );
  return bytes.buffer;
}

let fonts: OgFont[] | undefined;

export function loadOgFonts(): Promise<OgFont[]> {
  fonts ??= [
    {
      name: "Open Runde",
      data: decode(regularUrl),
      weight: 400,
      style: "normal",
    },
    {
      name: "Open Runde",
      data: decode(mediumUrl),
      weight: 500,
      style: "normal",
    },
    {
      name: "Open Runde",
      data: decode(semiboldUrl),
      weight: 600,
      style: "normal",
    },
    { name: "Open Runde", data: decode(boldUrl), weight: 700, style: "normal" },
    { name: "Geist Mono", data: decode(monoUrl), weight: 400, style: "normal" },
  ];
  return Promise.resolve(fonts);
}

/** Font family stacks for use in inline styles. */
export const FONT = {
  sans: "Open Runde",
  mono: "Geist Mono",
} as const;

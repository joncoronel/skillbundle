import "@tanstack/react-start/server-only";
import regularUrl from "@/assets/og/Allo-Regular.ttf?inline";
import mediumUrl from "@/assets/og/Allo-Medium.ttf?inline";
import semiboldUrl from "@/assets/og/Allo-Semibold.ttf?inline";
import boldUrl from "@/assets/og/Allo-Bold.ttf?inline";
import monoUrl from "@/assets/og/GoogleSansCode-Regular.ttf?inline";

/**
 * Fonts for `ImageResponse`: the site's own two faces, so a card reads like
 * the page it links to.
 *   - Allo (400/500/600/700): body and headings.
 *   - Google Sans Code (400): machine strings.
 *
 * Satori needs raw font bytes (ttf/otf/woff, NOT woff2) and can't use variable
 * fonts, and the site's files are both variable woff2. So
 * `scripts/build-og-fonts.py` cuts static ttf instances of the same faces into
 * src/assets/og/. Regenerate them with that script, not by hand. Its header
 * explains the optical size each Allo weight is pinned to.
 *
 * 700 is here although no reader downloads it: these bytes are used
 * server-side only, so the weight costs a card nothing. Satori has no
 * font-matching fallback: a weight it cannot find is substituted, not
 * synthesised, so every weight a template names has to be in this array.
 *
 * What keeps long names inside the card is `Title` in `templates.tsx`: it is
 * `nowrap` + `overflow: hidden` + `textOverflow: ellipsis`, so a name too wide
 * for the 1056px content box ellipsizes instead of clipping. Re-check by
 * rendering a long id after any font change.
 *
 * A Worker has no disk, so the files are bundled into it as base64
 * (`?inline`) and decoded on the first OG render of an isolate, not at
 * startup, so other requests don't pay for it.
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
    { name: FONT.sans, data: decode(regularUrl), weight: 400, style: "normal" },
    { name: FONT.sans, data: decode(mediumUrl), weight: 500, style: "normal" },
    {
      name: FONT.sans,
      data: decode(semiboldUrl),
      weight: 600,
      style: "normal",
    },
    { name: FONT.sans, data: decode(boldUrl), weight: 700, style: "normal" },
    { name: FONT.mono, data: decode(monoUrl), weight: 400, style: "normal" },
  ];
  return Promise.resolve(fonts);
}

/** Font family stacks for use in inline styles. */
export const FONT = {
  sans: "Allo",
  mono: "Google Sans Code",
} as const;

import regularUrl from "@/assets/og/OpenRunde-Regular.otf?inline";
import mediumUrl from "@/assets/og/OpenRunde-Medium.otf?inline";
import semiboldUrl from "@/assets/og/OpenRunde-Semibold.otf?inline";
import boldUrl from "@/assets/og/OpenRunde-Bold.otf?inline";
import monoUrl from "@/assets/og/GeistMono-Regular.ttf?inline";

/**
 * Stands in for lib/og/fonts.ts (swapped in by the `ogFonts` plugin in
 * vite.config.mts). Same faces, same API. lib/og/fonts.ts reads the files from
 * disk; a Worker has no disk, so they are bundled into the Worker as base64 and
 * decoded on the first OG render of an isolate, not at startup, so other
 * requests don't pay for it.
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

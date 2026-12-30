import "@tanstack/react-start/server-only";
import type { ReactElement, ReactNode } from "react";
import { ImageResponse } from "@/lib/og/image-response";
import { OG_SIZE } from "./theme";
import { og } from "./theme";
import { FONT, loadOgFonts } from "./fonts";

/**
 * Building blocks for the generated OG images. Satori (the layout engine in
 * src/lib/og/image-response.ts) supports only flexbox and a subset of CSS, so every
 * multi-child element carries an explicit `display: flex`, all colors are
 * literal sRGB (see `theme.ts`), and long strings are truncated in JS.
 *
 * Design system:
 *   - One family, Allo, carries every role, so the display end is built from
 *     weight and size rather than from a second face. No manual letter-spacing:
 *     Allo tightens large text itself through its optical size (pinned per
 *     weight in scripts/build-og-fonts.py), and negative tracking on top of it
 *     made titles cramped, the same thing the site found (src/fonts.css).
 *   - Google Sans Code is reserved for machine strings (install commands).
 *   - The site's light grey, white slabs and ink. Yellow is Peep, and nothing else.
 */

const PADDING = 72;

/** Peep behind an edge, as src/components/peep.tsx draws it. `width` is its width. */
function Peep({ width }: { width: number }) {
  return (
    <svg width={width} height={(width * 36) / 50} viewBox="0 0 50 36">
      <path d="M2 36V25a23 23 0 0 1 46 0v11z" fill={og.yolk} />
      <rect x="12" y="13" width="8.5" height="14" rx="4.25" fill={og.fg} />
      <rect x="26" y="13" width="8.5" height="14" rx="4.25" fill={og.fg} />
      <circle cx="15" cy="17" r="1.9" fill="#fff" />
      <circle cx="29" cy="17" r="1.9" fill="#fff" />
    </svg>
  );
}

/** Peep looking over the card's bottom edge, at the words. */
export function PeepingOver() {
  return (
    <div
      style={{ position: "absolute", right: 84, bottom: 0, display: "flex" }}
    >
      <Peep width={228} />
    </div>
  );
}

export function Wordmark({ size = 36 }: { size?: number }) {
  return (
    <div
      style={{
        display: "flex",
        fontSize: size,
        fontWeight: 700,
        lineHeight: 1,
        color: og.fg,
      }}
    >
      skillpeep
    </div>
  );
}

/**
 * Cache lifetimes for the rendered PNG, in seconds.
 *
 * The lifetime is a TIME bound and nothing tag-invalidates it: OG routes send
 * no `Cache-Tag` (src/server/og-response.ts), so a purge of the page a card
 * describes never reaches the PNG sitting in Workers Cache. So this value is
 * the window in which a card is allowed to disagree with the skill it
 * describes, and it has to be read as a correctness bound rather than a cost
 * knob.
 *
 * `DAY` is therefore the ceiling for any card built from the database. `YEAR` is
 * only sound for a card whose every input comes from the URL, where a data
 * change arrives as a DIFFERENT url with its own cache entry. It does not cover
 * a change to the card itself (the template, the fonts, the install-command
 * format): that lands under the SAME url and can be served stale for as long as
 * the entry lives. In practice a deploy ends that, since each deploy starts
 * the cache empty.
 */
export const OG_CACHE = { DAY: 86400, YEAR: 31536000 } as const;

/** Build the final PNG with the brand fonts attached. */
export async function renderOg(
  node: ReactElement,
  // `cache` adds a cache lifetime, in seconds, and picking the value is the
  // whole decision — see OG_CACHE above. It is written as `s-maxage`, which
  // src/server/og-response.ts reads and moves to the header Workers Cache
  // obeys (render once, serve, refresh in the background). The
  // org/repo/source cards read the database and take DAY; the skill card reads
  // nothing and takes YEAR. The section cards (`/compare`, etc.) omit it and
  // get og-response.ts's one-week default, since only a deploy changes them.
  opts?: { cache?: number },
): Promise<ImageResponse> {
  const fonts = await loadOgFonts();
  return new ImageResponse(node, {
    ...OG_SIZE,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- ttf Buffer is a valid font source at runtime; the typed signature expects ArrayBuffer
    fonts: fonts as any,
    ...(opts?.cache
      ? {
          headers: {
            "Cache-Control": `public, max-age=0, s-maxage=${opts.cache}, stale-while-revalidate=${opts.cache}`,
          },
        }
      : {}),
  });
}

/** What every card but the home page's sits in: the name on top, Peep at the bottom. */
export function Frame({
  category,
  children,
}: {
  /** What kind of page it is, in the corner. */
  category?: string;
  children: ReactNode;
}) {
  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        background: og.bg,
        color: og.fg,
        fontFamily: FONT.sans,
        padding: PADDING,
      }}
    >
      <PeepingOver />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Wordmark />
        {category ? (
          <div style={{ display: "flex", fontSize: 24, color: og.muted }}>
            {category}
          </div>
        ) : null}
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          justifyContent: "center",
          paddingBottom: 40,
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** A single short word set as large as the card allows — section names and the
 *  like. Distinct from `Title` in that it assumes fixed copy we wrote, so it
 *  can be set at hero scale and tracked hard without risking a wrap. */
export function WordHero({
  text,
  size = 104,
}: {
  text: string;
  size?: number;
}) {
  return (
    <div
      style={{
        display: "flex",
        fontSize: size,
        fontWeight: 700,
        lineHeight: 1,
        color: og.fg,
      }}
    >
      {text}
    </div>
  );
}

/** A single-line entity name in the sans (used where text is variable-length). */
export function Title({ text, size = 60 }: { text: string; size?: number }) {
  return (
    <div
      style={{
        display: "flex",
        fontSize: size,
        fontWeight: 700,
        lineHeight: 1.25,
        color: og.fg,
        maxWidth: "100%",
        overflow: "hidden",
        whiteSpace: "nowrap",
        textOverflow: "ellipsis",
      }}
    >
      {text}
    </div>
  );
}

export function Lede({ text, top = 20 }: { text: string; top?: number }) {
  return (
    <div
      style={{
        display: "flex",
        marginTop: top,
        fontSize: 27,
        lineHeight: 1.35,
        color: og.muted,
        maxWidth: 940,
      }}
    >
      {text}
    </div>
  );
}

/** Source / metadata line. */
export function MetaLine({ text }: { text: string }) {
  return (
    <div
      style={{
        display: "flex",
        marginTop: 16,
        fontSize: 24,
        fontWeight: 500,
        color: og.muted,
      }}
    >
      {text}
    </div>
  );
}

/**
 * Overview figures for any card that summarizes a collection. The figures are
 * the loudest thing on these cards, so they take the display treatment; the
 * labels stay at body weight so the pair reads as figure-then-name rather than
 * as two competing lines.
 */
export function StatStrip({
  stats,
  top = 48,
}: {
  stats: { value: string; label: string }[];
  top?: number;
}) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", marginTop: top }}>
      {stats.map((s, i) => (
        <div
          key={s.label}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 14,
            paddingLeft: i === 0 ? 0 : 44,
            paddingRight: 44,
            borderLeft: i === 0 ? "none" : `1px solid ${og.border}`,
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: 58,
              fontWeight: 700,
              lineHeight: 1,
              color: og.fg,
            }}
          >
            {s.value}
          </div>
          <div style={{ display: "flex", fontSize: 21, color: og.muted }}>
            {s.label}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A terminal-style install command in Google Sans Code. The command is truncated in
 *  JS so it never overflows (Satori won't reliably ellipsize a flex child). */
export function CommandRow({ command }: { command: string }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "16px 22px",
        borderRadius: 20,
        background: og.surface,
        fontFamily: FONT.mono,
        fontSize: 22,
        color: og.fg,
        whiteSpace: "nowrap",
      }}
    >
      <div style={{ display: "flex", color: og.muted }}>$</div>
      <div style={{ display: "flex" }}>{truncate(command, 60)}</div>
    </div>
  );
}

/** Truncate to a hard character budget so single-line text never overflows. */
export function truncate(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  return t.slice(0, max - 1).trimEnd() + "…";
}

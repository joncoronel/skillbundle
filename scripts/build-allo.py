"""
Builds the browser face for Allo (https://github.com/joshpuckett/allo), the
app's sans in the TanStack Start app (src/), from the `allo-font` npm package.

Why not use the package's CSS as is: its variable file is 375 KB (Latin and
Cyrillic, every weight). This app sets Latin only, so this cuts it to the same
Google `latin` range Open Runde is cut to (scripts/build-open-runde.py), plus
the arrows Allo's `clig` feature draws for `->`, `<-`, `=>` and friends.

Then it narrows the weight axis to 400-700: the app uses 400, 500, 600 and 700
and nothing else. One file still serves all four (Open Runde needed a file per
weight).

The optical-size axis (9-32) is KEPT, so Allo sets small text looser and large
text tighter by itself (`font-optical-sizing: auto` is the browser default).
That is why the Start app drops the site's manual heading letter-spacing
(src/fonts.css): with both, headings came out cramped. Decided from a
side-by-side, Dec 8 2026: pinning optical size to 14 saved 74 KB and looked
close, but this is the face as designed.

Measured on 1.2.4: 375 KB as shipped, 181 KB after the Latin subset, 133 KB
with weights 400-700 (this build), 59 KB if optical size were pinned too.
Open Runde's four files were 106 KB.

Every OpenType feature is kept, including `tnum`, which Allo has natively.

Uses `AlloVariableFriendly.woff2`, the file `allo-font/friendly` loads: the
variable font with roundness fixed at 50 (Allo's default). The full
`AlloVariable.woff2` adds a roundness axis we don't use.

No obliques: the app has no italic style and never did (Open Runde had none
either, so emphasis was synthesised and still is).

Output:
  src/fonts/allo-latin.woff2

The licence travels with it: src/fonts/OFL-allo.txt, copied from the package.

Run with fontTools and brotli installed (pip install fonttools brotli):
  python scripts/build-allo.py
after `pnpm install`, so node_modules/allo-font exists. Rebuild when bumping
allo-font.
"""

from pathlib import Path
import json
import shutil

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
PACKAGE = ROOT / "node_modules" / "allo-font"
SOURCE = PACKAGE / "fonts" / "webfonts" / "AlloVariableFriendly.woff2"
OUT_DIR = ROOT / "src" / "fonts"

# The Google `latin` subset, as in scripts/build-open-runde.py, plus the Arrows
# block (U+2190-21FF) because Allo's on-by-default `clig` turns typed arrows
# into arrow glyphs, which must be in the file to render in Allo.
UNICODES = (
    "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,"
    "U+0304,U+0308,U+0329,U+2000-206F,U+2074,U+20AC,U+2122,U+2190-21FF,"
    "U+2212,U+2215,U+FEFF,U+FFFD"
)

AXIS_LIMITS = {"wght": (400, 700)}


def main() -> None:
    version = json.loads((PACKAGE / "package.json").read_text())["version"]
    # Keep upstream's head.modified so identical input rebuilds identical bytes.
    font = TTFont(SOURCE, recalcTimestamp=False)

    options = subset.Options()
    options.layout_features = ["*"]
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=subset.parse_unicodes(UNICODES))
    subsetter.subset(font)
    font = instancer.instantiateVariableFont(font, AXIS_LIMITS)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / "allo-latin.woff2"
    # Flavor goes on the font: subset.Options.flavor is read only by the CLI.
    font.flavor = "woff2"
    font.save(out)
    shutil.copyfile(PACKAGE / "OFL.txt", OUT_DIR / "OFL-allo.txt")

    print(
        f"allo-font {version}: {SOURCE.stat().st_size // 1024} KB"
        f" -> {out.stat().st_size // 1024} KB ({out.relative_to(ROOT)})"
    )


if __name__ == "__main__":
    main()

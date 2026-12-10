"""
Builds the share-image fonts: the faces `src/lib/og/fonts.ts` hands to Satori
when it draws the OG cards. They are the site's own two faces, Allo and Google
Sans Code, so a card reads like the page it links to.

Why the site's files can't be used directly: Satori reads TTF, OTF or WOFF,
not WOFF2, and it has no support for variable fonts. Both site files are
variable WOFF2. So this script pins each one to static instances and saves
them as TTF.

Allo, from the `allo-font` package (the same source as scripts/build-allo.py),
at the four weights the card templates name: 400, 500, 600, 700. Satori has
no font matching, so a weight a template asks for has to be one of these.

Allo's optical-size axis (9-32) can't stay variable either, so each weight is
pinned to the optical size the browser would pick for the text that weight
sets on the cards (src/lib/og/templates.tsx):
  - 400 and 500 at 22: labels and body text, 20 to 27px.
  - 600 and 700 at 32: titles and headings, 30 to 70px (32 is the axis max,
    which is what the browser uses for anything larger).
If a template starts using a weight at a very different size, revisit this.

Google Sans Code, from the site's own src/fonts/google-sans-code-latin.woff2
(the Google Fonts `latin` file, see src/fonts.css), at 400: the cards set one
mono string, the install command.

Both are cut to the same Latin range as the site's files, so a card can render
exactly the characters a page can.

Output:
  src/assets/og/Allo-{Regular,Medium,Semibold,Bold}.ttf
  src/assets/og/GoogleSansCode-Regular.ttf

The licences are the site's: src/fonts/OFL-allo.txt and
src/fonts/OFL-google-sans-code.txt.

Run with fontTools and brotli installed (pip install -r scripts/requirements.txt):
  python scripts/build-og-fonts.py
after `pnpm install`, so node_modules/allo-font exists. Rebuild when bumping
allo-font or replacing the Google Sans Code file.
"""

from pathlib import Path
import importlib.util

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent

# The Allo source file and the Latin range come from scripts/build-allo.py, so
# the cards and the site always cut the same face to the same glyph set. Its
# file name has a hyphen, so it is loaded by path rather than imported.
_spec = importlib.util.spec_from_file_location(
    "build_allo", Path(__file__).with_name("build-allo.py")
)
build_allo = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(build_allo)

ALLO = build_allo.SOURCE
UNICODES = build_allo.UNICODES
MONO = ROOT / "src" / "fonts" / "google-sans-code-latin.woff2"
OUT_DIR = ROOT / "src" / "assets" / "og"

# weight -> (file name, optical size). See the header for the sizes.
ALLO_INSTANCES = {
    400: ("Allo-Regular.ttf", 22),
    500: ("Allo-Medium.ttf", 22),
    600: ("Allo-Semibold.ttf", 32),
    700: ("Allo-Bold.ttf", 32),
}


def cut(source: Path, axes: dict, out: Path) -> None:
    # Keep upstream's head.modified so identical input rebuilds identical bytes.
    font = TTFont(source, recalcTimestamp=False)
    options = subset.Options()
    options.layout_features = ["*"]
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=subset.parse_unicodes(UNICODES))
    subsetter.subset(font)
    font = instancer.instantiateVariableFont(font, axes)
    font.flavor = None
    font.save(out)
    print(f"{out.relative_to(ROOT)}: {out.stat().st_size // 1024} KB")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for weight, (name, opsz) in ALLO_INSTANCES.items():
        cut(ALLO, {"wght": weight, "opsz": opsz}, OUT_DIR / name)
    cut(MONO, {"wght": 400}, OUT_DIR / "GoogleSansCode-Regular.ttf")


if __name__ == "__main__":
    main()

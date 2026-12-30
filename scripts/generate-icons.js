/**
 * Makes the icons and logo files from one drawing of Peep, the logo. The page draws its
 * own (src/components/peep.tsx), so a change to the shape goes in both, and in
 * src/lib/og/templates.tsx, where it is always behind the card's edge.
 *
 * Run with: node scripts/generate-icons.js
 */
const fs = require("fs");
const path = require("path");
// sharp ships as a transitive (pnpm) dependency, so it is not resolvable by
// name from here. Glob the store rather than hard-coding a version: the path
// was pinned to sharp@0.34.5 and silently broke when the dependency moved to
// 0.35.3, which is a stale-path failure nobody notices until they regenerate.
const sharpDir = fs
  .readdirSync(path.join(__dirname, "..", "node_modules", ".pnpm"))
  .find((d) => d.startsWith("sharp@"));
if (!sharpDir) {
  throw new Error("sharp not found in node_modules/.pnpm — run `pnpm install`");
}
const sharp = require(
  path.join(
    __dirname,
    "..",
    "node_modules",
    ".pnpm",
    sharpDir,
    "node_modules",
    "sharp",
  ),
);

const ROOT = path.join(__dirname, "..");
const GROUND = "#f0efed";
const YOLK = "#ffc928";
const INK = "#1c1b19";

// Peep, as src/components/peep.tsx draws it, looking a little up and to the side.
const PEEP = `
    <path d="M2 25a23 23 0 0 1 46 0v5a6 6 0 0 1-6 6H8a6 6 0 0 1-6-6z" fill="${YOLK}" />
    <rect x="15.25" y="12.5" width="8.5" height="14" rx="4.25" fill="${INK}" />
    <rect x="29.25" y="12.5" width="8.5" height="14" rx="4.25" fill="${INK}" />
    <circle cx="20.3" cy="16.8" r="2" fill="#fff" />
    <circle cx="34.3" cy="16.8" r="2" fill="#fff" />`;

/** On its own, for a tab and for other sites to put on theirs. */
const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 36">${PEEP}
</svg>
`;
/** Square, as a favicon has to be. */
const TAB = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -7 50 50">${PEEP}
</svg>
`;
/** An app icon: Peep coming up over the bottom edge. The system rounds the corners, and
 *  the eyes stay inside the part it promises to keep. */
const APP = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${GROUND}" />
  <g transform="translate(56 152) scale(8)">
    <path d="M2 45V25a23 23 0 0 1 46 0v20z" fill="${YOLK}" />${PEEP}
  </g>
</svg>`;

async function png(svg, size) {
  return sharp(svg, { density: 600 }).resize(size, size).png().toBuffer();
}

/** Pack a set of PNG buffers into a single .ico (PNG-compressed, Vista+). */
function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);

  const entries = [];
  const dirSize = 6 + images.length * 16;
  let offset = dirSize;
  for (const img of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(img.size >= 256 ? 0 : img.size, 0); // width (0 = 256)
    entry.writeUInt8(img.size >= 256 ? 0 : img.size, 1); // height
    entry.writeUInt8(0, 2); // palette
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(img.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += img.data.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

async function main() {
  const write = (file, data) => {
    fs.mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, file), data);
    console.log(`wrote ${file}`);
  };
  const tab = Buffer.from(TAB);
  const app = Buffer.from(APP);

  write("src/assets/icon.svg", TAB);
  write(
    "src/assets/favicon.ico",
    buildIco(
      await Promise.all(
        [16, 32, 48].map(async (size) => ({
          size,
          data: await png(tab, size),
        })),
      ),
    ),
  );
  write("src/assets/apple-icon.png", await png(app, 180));
  for (const size of [192, 512])
    write(`public/icons/icon-${size}.png`, await png(app, size));

  // For status pages, directories and the like. It works on light and on dark.
  write("public/logos/skillpeep.svg", MARK);
  write(
    "public/logos/skillpeep.png",
    await sharp(Buffer.from(MARK), { density: 1600 })
      .resize({ width: 1024 })
      .png()
      .toBuffer(),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

// Carries the live release's JS/CSS/font files into the new build, so both
// releases' files are served while a deploy switches over. Run between
// `vite build` and `cf deploy --prebuilt` (pnpm deploy:staging,
// deploy:production).
//
// Why: for a while after a deploy, requests land on the old and the new
// Worker version at random (measured Dec 8 2026). A page from one release can
// then ask for a chunk only the other release has, and break. Cloudflare's own
// fix is to keep the previous release's files in the new version
// (developers.cloudflare.com/workers/versions-and-deployments/version-skew/).
// Vite's content-hashed names let both sets sit side by side.
//
// How:
//   1. List this build's own files in the Build Output's assets/ folder.
//   2. Fetch the live release's list from `${WORKER_URL}/asset-manifest.json`
//      and download every file this build doesn't have.
//   3. Write this build's OWN list (not the carried files) as the new
//      asset-manifest.json, so the next deploy carries this release only and
//      the folder doesn't grow forever.
//
// Fetches from the live site rather than a saved local copy, so it works the
// same from a laptop and from Workers Builds, whose clean machines keep no
// previous build output. Needs WORKER_URL (read from the env files locally; a
// build variable in Workers Builds). Never fails the deploy: on any problem
// it warns and ships the new build alone.

import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Where @cloudflare/vite-plugin v2 writes the Worker's static assets (its
// Build Output, .cloudflare/output/v1). `cf deploy --prebuilt` uploads them
// from here.
const DIST = ".cloudflare/output/v1/workers/default/assets";
const ASSETS = join(DIST, "assets");
const MANIFEST = "asset-manifest.json";
const CONCURRENCY = 16;

const own = (await readdir(ASSETS)).sort();
const ownSet = new Set(own);
let carried = 0;

const url = process.env.WORKER_URL;
if (!url) {
  console.warn("keep-previous-assets: WORKER_URL not set; not carrying files.");
} else {
  try {
    const res = await fetch(new URL(`/${MANIFEST}`, url));
    if (res.status === 404) {
      console.log("keep-previous-assets: live site has no manifest yet.");
    } else if (!res.ok) {
      throw new Error(`manifest ${res.status}`);
    } else {
      const { files } = await res.json();
      const missing = (Array.isArray(files) ? files : []).filter(
        (f) => typeof f === "string" && /^[\w.-]+$/.test(f) && !ownSet.has(f),
      );
      let next = 0;
      let failed = 0;
      await Promise.all(
        Array.from({ length: CONCURRENCY }, async () => {
          while (next < missing.length) {
            const file = missing[next++];
            const r = await fetch(new URL(`/assets/${file}`, url));
            if (!r.ok) {
              failed++;
              continue;
            }
            await writeFile(
              join(ASSETS, file),
              Buffer.from(await r.arrayBuffer()),
            );
            carried++;
          }
        }),
      );
      console.log(
        `keep-previous-assets: carried ${carried} of ${missing.length} previous files` +
          (failed ? ` (${failed} unavailable)` : "") +
          ` alongside ${own.length} new ones.`,
      );
    }
  } catch (e) {
    console.warn(`keep-previous-assets: skipped (${e.message}).`);
  }
}

await writeFile(join(DIST, MANIFEST), JSON.stringify({ files: own }) + "\n");

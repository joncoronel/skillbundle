import type { ReactNode } from "react";
import satori, { init as initSatori } from "satori/standalone";
import { Resvg, initWasm as initResvg } from "@resvg/resvg-wasm";
import layoutWasm from "satori/layout.wasm?module";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm?module";

/**
 * ImageResponse for the share images (src/lib/og/ holds every card's design):
 * Satori lays the element out as SVG, resvg turns that into a PNG. Same API
 * and pipeline as Next's `next/og`, which the cards were first built on.
 *
 * Workers can't compile WebAssembly from bytes at runtime, which is how
 * Satori's default build and `@vercel/og` load theirs. So this uses Satori's
 * `standalone` build and resvg's wasm package, with both binaries imported as
 * compiled modules (`.wasm?module`), the documented Workers way. They are
 * initialised once per isolate, on the first render.
 *
 * Satori is pinned to an exact version because its layout changes between minor
 * releases: compare every card before and after moving it. Its defaults are
 * CSS's own since 0.42, so a full-size element with padding needs
 * `boxSizing: "border-box"`, or the card runs off its edges.
 *
 * Covers what src/lib/og/ uses: width, height, fonts, headers and status. No
 * emoji or `debug`.
 */

type Options = {
  width: number;
  height: number;
  fonts?: Parameters<typeof satori>[1]["fonts"];
  headers?: HeadersInit;
  status?: number;
};

let ready: Promise<void> | undefined;

function initOnce(): Promise<void> {
  ready ??= Promise.all([initSatori(layoutWasm), initResvg(resvgWasm)]).then(
    () => undefined,
  );
  return ready;
}

async function renderPng(node: ReactNode, options: Options) {
  await initOnce();
  const svg = await satori(node, {
    width: options.width,
    height: options.height,
    fonts: options.fonts ?? [],
  });
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: options.width },
  });
  const png = resvg.render();
  const bytes = png.asPng();
  png.free();
  resvg.free();
  return bytes;
}

export class ImageResponse extends Response {
  constructor(node: ReactNode, options: Options) {
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          controller.enqueue(await renderPng(node, options));
          controller.close();
        } catch (error) {
          controller.error(error);
        }
      },
    });
    const headers = new Headers({
      "Content-Type": "image/png",
      // next/og's default.
      "Cache-Control": "public, immutable, no-transform, max-age=31536000",
    });
    new Headers(options.headers).forEach((value, key) =>
      headers.set(key, value),
    );
    super(body, { status: options.status ?? 200, headers });
  }
}

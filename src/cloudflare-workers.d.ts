// The one part of `cloudflare:workers` this app uses: the Workers Cache handle.
// Shapes from https://developers.cloudflare.com/workers/cache/purge/.
// Replace with `wrangler types` output if more of the runtime is needed.
declare module "cloudflare:workers" {
  type PurgeOptions =
    { tags?: string[]; pathPrefixes?: string[] } | { purgeEverything: true };
  type PurgeResult = {
    success: boolean;
    errors?: { code: number; message: string }[];
  };
  export const cache: {
    purge(options: PurgeOptions): Promise<PurgeResult>;
    invalidate(options: PurgeOptions): Promise<PurgeResult>;
  };
}

// A `.wasm?module` import is a compiled module, uploaded beside the Worker
// (Workers can't compile WebAssembly from bytes at runtime).
declare module "*.wasm?module" {
  const wasm: WebAssembly.Module;
  export default wasm;
}

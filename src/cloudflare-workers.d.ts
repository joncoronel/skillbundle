// The parts of `cloudflare:workers` this app uses: the Workers Cache handle, and the
// database, files and vectors. Cache shapes from https://developers.cloudflare.com/workers/cache/purge/.
// Hand-written on purpose: the Cloudflare Vite plugin's generated types
// (`cf workers types`, turned off in vite.config.mts) declare every workerd
// global, which would retype the browser code too.
declare module "cloudflare:workers" {
  export const env: {
    DB?: import("./server/d1/database").Database;
    FILES?: import("./server/d1/database").FileStore;
    VECTORS?: import("./server/d1/database").VectorIndex;
    ADD_REQUESTED?: import("./server/d1/admin").SyncRuns;
  };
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

// The Workers Cache API's default cache (src/server/github-stars.ts). Not in
// the DOM lib's CacheStorage.
interface CacheStorage {
  readonly default: Cache;
}

// A `.wasm?module` import is a compiled module, uploaded beside the Worker
// (Workers can't compile WebAssembly from bytes at runtime).
declare module "*.wasm?module" {
  const wasm: WebAssembly.Module;
  export default wasm;
}

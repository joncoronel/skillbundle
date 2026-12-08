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

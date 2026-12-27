import { createFileRoute } from "@tanstack/react-router";
import { USE_D1 } from "@/lib/backend";
import { files } from "@/server/d1/bindings";

/**
 * One raw SKILL.md, by the SHA-256 of its bytes, for the History tab's diffs. What
 * a hash stands for never changes, so it is cached for a year.
 *
 * Strangers wrote these files and this is our own address, so a browser must never
 * run one as a page: it is sent as plain text, sandboxed, and not to be guessed at.
 */
export const Route = createFileRoute("/api/skill-file/$hash")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        // The jobs' versionFileKey (jobs/src/version-files.ts).
        const file =
          USE_D1 && /^[0-9a-f]{64}$/.test(params.hash)
            ? await files().get(`versions/${params.hash}`)
            : null;
        if (!file) return new Response("Not found", { status: 404 });
        return new Response(file.body, {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Cloudflare-CDN-Cache-Control": "public, max-age=31536000",
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Cache-Policy": "year",
          },
        });
      },
    },
  },
});

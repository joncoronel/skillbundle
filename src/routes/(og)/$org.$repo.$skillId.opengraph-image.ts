import { createFileRoute } from "@tanstack/react-router";
import { ogResponse } from "@/server/og-response";

// The share card for a GitHub skill page.
export const Route = createFileRoute(
  "/(og)/$org/$repo/$skillId/opengraph-image",
)({
  server: {
    handlers: {
      GET: async ({ params }) => {
        // Loaded on demand, so the renderer (Satori, resvg, fonts) is not in
        // the bundle every request evaluates.
        const { skillOgImage } = await import("@/lib/og/images");
        return ogResponse(() =>
          skillOgImage(`${params.org}/${params.repo}`, params.skillId),
        );
      },
    },
  },
});

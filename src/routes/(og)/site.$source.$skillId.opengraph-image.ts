import { createFileRoute } from "@tanstack/react-router";
import { ogResponse } from "@/server/og-response";

// The share card for a well-known site's skill page.
export const Route = createFileRoute(
  "/(og)/site/$source/$skillId/opengraph-image",
)({
  server: {
    handlers: {
      GET: async ({ params }) => {
        // Loaded on demand, so the renderer (Satori, resvg, fonts) is not in
        // the bundle every request evaluates.
        const { skillOgImage } = await import("@/lib/og/images");
        return ogResponse(() => skillOgImage(params.source, params.skillId));
      },
    },
  },
});

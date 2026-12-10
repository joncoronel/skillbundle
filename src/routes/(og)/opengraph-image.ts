import { createFileRoute } from "@tanstack/react-router";
import { ogResponse } from "@/server/og-response";

// The site-wide share card.
export const Route = createFileRoute("/(og)/opengraph-image")({
  server: {
    handlers: {
      GET: async () => {
        // Loaded on demand, so the renderer (Satori, resvg, fonts) is not in
        // the bundle every request evaluates.
        const { brandOgImage } = await import("@/lib/og/images");
        return ogResponse(brandOgImage);
      },
    },
  },
});

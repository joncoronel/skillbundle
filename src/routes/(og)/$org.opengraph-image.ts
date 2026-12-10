import { createFileRoute } from "@tanstack/react-router";
import { ogResponse } from "@/server/og-response";

// The share card for an org's page.
export const Route = createFileRoute("/(og)/$org/opengraph-image")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        // Loaded on demand, so the renderer (Satori, resvg, fonts) is not in
        // the bundle every request evaluates.
        const { orgOgImage } = await import("@/lib/og/images");
        return ogResponse(() => orgOgImage(params.org));
      },
    },
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { ogResponse } from "~/server/og-response";

// A bundle's share card. `v` is the bundle's updatedAt, in the path so each
// version is its own cache entry (see bundleOgImage in src/lib/og/images.tsx).
// Reads without a sign-in, so a private bundle gets the brand card.
export const Route = createFileRoute("/(og)/bundle/$id/og/$v")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        // Loaded on demand, so the renderer (Satori, resvg, fonts) is not in
        // the bundle every request evaluates.
        const { bundleOgImage } = await import("~/lib/og/images");
        return ogResponse(() => bundleOgImage(params.id, params.v));
      },
    },
  },
});

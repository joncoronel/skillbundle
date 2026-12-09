import { createFileRoute } from "@tanstack/react-router";
import { bundleOgImage } from "@/lib/og/images";
import { ogResponse } from "~/server/og-response";

// A bundle's share card. `v` is the bundle's updatedAt, in the path so each
// version is its own cache entry (see bundleOgImage in lib/og/images.tsx).
// Reads without a sign-in, so a private bundle gets the brand card.
export const Route = createFileRoute("/(og)/bundle/$id/og/$v")({
  server: {
    handlers: {
      GET: ({ params }) => ogResponse(() => bundleOgImage(params.id, params.v)),
    },
  },
});

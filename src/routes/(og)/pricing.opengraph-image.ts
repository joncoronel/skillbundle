import { createFileRoute } from "@tanstack/react-router";
import { ogResponse } from "~/server/og-response";

// src/pages/pricing/opengraph-image.tsx, served at the same path.
export const Route = createFileRoute("/(og)/pricing/opengraph-image")({
  server: {
    handlers: {
      GET: async () => {
        // Loaded on demand; see src/server/og-response.ts.
        const { default: Image } =
          await import("~/pages/pricing/opengraph-image");
        return ogResponse(Image);
      },
    },
  },
});

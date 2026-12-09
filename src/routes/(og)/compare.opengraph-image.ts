import { createFileRoute } from "@tanstack/react-router";
import { ogResponse } from "~/server/og-response";

// src/pages/compare/opengraph-image.tsx, served at the same path.
export const Route = createFileRoute("/(og)/compare/opengraph-image")({
  server: {
    handlers: {
      GET: async () => {
        // Loaded on demand; see src/server/og-response.ts.
        const { default: Image } =
          await import("~/pages/compare/opengraph-image");
        return ogResponse(Image);
      },
    },
  },
});

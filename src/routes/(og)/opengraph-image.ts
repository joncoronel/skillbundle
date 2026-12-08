import { createFileRoute } from "@tanstack/react-router";
import { brandOgImage } from "@/lib/og/images";
import { ogResponse } from "~/server/og-response";

// The site-wide card (app/opengraph-image.tsx).
export const Route = createFileRoute("/(og)/opengraph-image")({
  server: {
    handlers: {
      GET: () => ogResponse(brandOgImage),
    },
  },
});

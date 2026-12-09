import { createFileRoute } from "@tanstack/react-router";
import Image from "~/pages/pricing/opengraph-image";
import { ogResponse } from "~/server/og-response";

// src/pages/pricing/opengraph-image.tsx, served at the same path.
export const Route = createFileRoute("/(og)/pricing/opengraph-image")({
  server: { handlers: { GET: () => ogResponse(Image) } },
});

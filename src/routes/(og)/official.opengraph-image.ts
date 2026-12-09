import { createFileRoute } from "@tanstack/react-router";
import Image from "~/pages/official/opengraph-image";
import { ogResponse } from "~/server/og-response";

// src/pages/official/opengraph-image.tsx, served at the same path.
export const Route = createFileRoute("/(og)/official/opengraph-image")({
  server: { handlers: { GET: () => ogResponse(Image) } },
});

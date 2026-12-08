import { createFileRoute } from "@tanstack/react-router";
import Image from "@/app/(main)/pricing/opengraph-image";
import { ogResponse } from "~/server/og-response";

// app/(main)/pricing/opengraph-image.tsx, served at the same path.
export const Route = createFileRoute("/(og)/pricing/opengraph-image")({
  server: { handlers: { GET: () => ogResponse(Image) } },
});

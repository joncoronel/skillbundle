import { createFileRoute } from "@tanstack/react-router";
import Image from "@/app/(main)/compare/opengraph-image";
import { ogResponse } from "~/server/og-response";

// app/(main)/compare/opengraph-image.tsx, served at the same path.
export const Route = createFileRoute("/(og)/compare/opengraph-image")({
  server: { handlers: { GET: () => ogResponse(Image) } },
});

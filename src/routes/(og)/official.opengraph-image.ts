import { createFileRoute } from "@tanstack/react-router";
import Image from "@/app/(main)/official/opengraph-image";
import { ogResponse } from "~/server/og-response";

// app/(main)/official/opengraph-image.tsx, served at the same path.
export const Route = createFileRoute("/(og)/official/opengraph-image")({
  server: { handlers: { GET: () => ogResponse(Image) } },
});

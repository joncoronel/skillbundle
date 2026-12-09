import { createFileRoute } from "@tanstack/react-router";
import { sourceOgImage } from "@/lib/og/images";
import { ogResponse } from "~/server/og-response";

// The share card for a well-known site's page.
export const Route = createFileRoute("/(og)/site/$source/opengraph-image")({
  server: {
    handlers: {
      GET: ({ params }) =>
        ogResponse(() => sourceOgImage(params.source, "Source")),
    },
  },
});

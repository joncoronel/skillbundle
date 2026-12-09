import { createFileRoute } from "@tanstack/react-router";
import { orgOgImage } from "@/lib/og/images";
import { ogResponse } from "~/server/og-response";

// The share card for an org's page.
export const Route = createFileRoute("/(og)/$org/opengraph-image")({
  server: {
    handlers: {
      GET: ({ params }) => ogResponse(() => orgOgImage(params.org)),
    },
  },
});

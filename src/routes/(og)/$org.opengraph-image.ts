import { createFileRoute } from "@tanstack/react-router";
import { orgOgImage } from "@/lib/og/images";
import { ogResponse } from "~/server/og-response";

// app/(main)/[org]/opengraph-image.tsx
export const Route = createFileRoute("/(og)/$org/opengraph-image")({
  server: {
    handlers: {
      GET: ({ params }) => ogResponse(() => orgOgImage(params.org)),
    },
  },
});

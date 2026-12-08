import { createFileRoute } from "@tanstack/react-router";
import { skillOgImage } from "@/lib/og/images";
import { ogResponse } from "~/server/og-response";

// app/(main)/site/[source]/[skillId]/opengraph-image.tsx
export const Route = createFileRoute(
  "/(og)/site/$source/$skillId/opengraph-image",
)({
  server: {
    handlers: {
      GET: ({ params }) =>
        ogResponse(() => skillOgImage(params.source, params.skillId)),
    },
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { skillOgImage } from "@/lib/og/images";
import { ogResponse } from "~/server/og-response";

// The share card for a GitHub skill page.
export const Route = createFileRoute(
  "/(og)/$org/$repo/$skillId/opengraph-image",
)({
  server: {
    handlers: {
      GET: ({ params }) =>
        ogResponse(() =>
          skillOgImage(`${params.org}/${params.repo}`, params.skillId),
        ),
    },
  },
});

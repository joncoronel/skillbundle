import { createFileRoute } from "@tanstack/react-router";
import { sourceOgImage } from "@/lib/og/images";
import { ogResponse } from "~/server/og-response";

// The share card for a GitHub repo's page.
export const Route = createFileRoute("/(og)/$org/$repo/opengraph-image")({
  server: {
    handlers: {
      GET: ({ params }) =>
        ogResponse(() =>
          sourceOgImage(`${params.org}/${params.repo}`, "Repository"),
        ),
    },
  },
});

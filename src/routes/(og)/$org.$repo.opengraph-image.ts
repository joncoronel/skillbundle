import { createFileRoute } from "@tanstack/react-router";
import { ogResponse } from "~/server/og-response";

// The share card for a GitHub repo's page.
export const Route = createFileRoute("/(og)/$org/$repo/opengraph-image")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        // Loaded on demand, so the renderer (Satori, resvg, fonts) is not in
        // the bundle every request evaluates.
        const { sourceOgImage } = await import("~/lib/og/images");
        return ogResponse(() =>
          sourceOgImage(`${params.org}/${params.repo}`, "Repository"),
        );
      },
    },
  },
});

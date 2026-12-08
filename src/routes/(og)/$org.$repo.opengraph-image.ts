import { createFileRoute } from "@tanstack/react-router";
import { sourceOgImage } from "@/lib/og/images";
import { ogResponse } from "~/server/og-response";

// app/(main)/[org]/[repo]/opengraph-image.tsx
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

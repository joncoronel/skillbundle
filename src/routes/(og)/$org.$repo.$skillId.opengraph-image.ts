import { createFileRoute } from "@tanstack/react-router";
import { skillOgImage } from "@/lib/og/images";
import { ogResponse } from "~/server/og-response";

// app/(main)/[org]/[repo]/[skillId]/opengraph-image.tsx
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

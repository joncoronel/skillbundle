import { createFileRoute } from "@tanstack/react-router";
import { bundleOgImage } from "@/lib/og/images";
import { ogResponse } from "~/server/og-response";

// app/(main)/bundle/[id]/og/[v]/route.tsx. `v` is the bundle's updatedAt, in
// the path so each version is its own cache entry (see that file). Reads
// without a sign-in, so a private bundle gets the brand card, as on Next.
export const Route = createFileRoute("/(og)/bundle/$id/og/$v")({
  server: {
    handlers: {
      GET: ({ params }) => ogResponse(() => bundleOgImage(params.id, params.v)),
    },
  },
});

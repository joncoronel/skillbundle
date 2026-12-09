import { createFileRoute } from "@tanstack/react-router";
import manifest from "~/server/manifest";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// src/server/manifest.ts, at the URL Next gives it. The root route links it.
export const Route = createFileRoute("/(meta)/manifest.webmanifest")({
  server: {
    handlers: {
      GET: () =>
        new Response(JSON.stringify(manifest()), {
          headers: {
            "Content-Type": "application/manifest+json",
            ...staticPageCacheHeaders(),
          },
        }),
    },
  },
});

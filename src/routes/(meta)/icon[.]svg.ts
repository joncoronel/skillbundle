import { createFileRoute } from "@tanstack/react-router";
import svg from "@/app/icon.svg?raw";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// app/icon.svg (see src/server/static-file.ts).
export const Route = createFileRoute("/(meta)/icon.svg")({
  server: {
    handlers: {
      GET: () =>
        new Response(svg, {
          headers: {
            "Content-Type": "image/svg+xml",
            ...staticPageCacheHeaders(),
          },
        }),
    },
  },
});

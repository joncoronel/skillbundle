import { createFileRoute } from "@tanstack/react-router";
import { robotsTxt } from "~/server/robots-txt";
import { staticPageCacheHeaders } from "~/server/cache-headers";

// src/server/robots.ts. Changes only with a deploy, so cached like a static page.
export const Route = createFileRoute("/(meta)/robots.txt")({
  server: {
    handlers: {
      GET: () =>
        new Response(robotsTxt(), {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            ...staticPageCacheHeaders(),
          },
        }),
    },
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { proxyOpenPanel } from "~/server/openpanel-proxy";

// The OpenPanel beacon (app/api/op/[...path]/route.ts). Never cached.
export const Route = createFileRoute("/api/op/$")({
  server: {
    handlers: {
      GET: ({ request }) => proxyOpenPanel(request),
      POST: ({ request }) => proxyOpenPanel(request),
    },
  },
});

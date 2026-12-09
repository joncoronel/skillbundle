import { createFileRoute } from "@tanstack/react-router";
import file from "~/assets/apple-icon.png?inline";
import { staticFile } from "~/server/static-file";

// src/assets/apple-icon.png (see src/server/static-file.ts).
export const Route = createFileRoute("/(meta)/apple-icon.png")({
  server: { handlers: { GET: () => staticFile(file, "image/png") } },
});

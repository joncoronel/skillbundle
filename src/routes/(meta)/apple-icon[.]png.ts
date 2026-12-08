import { createFileRoute } from "@tanstack/react-router";
import file from "@/app/apple-icon.png?inline";
import { staticFile } from "~/server/static-file";

// app/apple-icon.png (see src/server/static-file.ts).
export const Route = createFileRoute("/(meta)/apple-icon.png")({
  server: { handlers: { GET: () => staticFile(file, "image/png") } },
});

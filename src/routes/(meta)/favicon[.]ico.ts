import { createFileRoute } from "@tanstack/react-router";
import file from "@/app/favicon.ico?inline";
import { staticFile } from "~/server/static-file";

// app/favicon.ico (see src/server/static-file.ts).
export const Route = createFileRoute("/(meta)/favicon.ico")({
  server: { handlers: { GET: () => staticFile(file, "image/x-icon") } },
});

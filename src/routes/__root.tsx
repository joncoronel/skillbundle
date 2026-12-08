/// <reference types="vite/client" />
import type { ReactNode } from "react";
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import type { ConvexReactClient } from "convex/react";
import type { AuthState } from "../lib/auth-gates";
import { Providers } from "../providers";
import globalsCss from "@/app/globals.css?url";
import fontsCss from "../fonts.css?url";
import alloWoff2 from "../fonts/allo-latin.woff2?url";

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient;
  convexClient: ConvexReactClient;
  auth: AuthState;
}>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "SkillBundle" },
      {
        name: "description",
        content:
          "Find the right AI coding skills and stay on top of the ones you use",
      },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      // The sans is used on every page, so fetch it with the HTML instead of
      // waiting for the stylesheet to name it. Same hashed URL as fonts.css.
      {
        rel: "preload",
        href: alloWoff2,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
      { rel: "stylesheet", href: fontsCss },
      { rel: "stylesheet", href: globalsCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "preconnect",
        href: "https://fonts.gstatic.com",
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Google+Sans+Code:wght@300..800&display=swap",
      },
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
    ],
  }),
  shellComponent: RootDocument,
  component: RootComponent,
});

function RootComponent() {
  const { convexClient } = Route.useRouteContext();
  return (
    <Providers convexClient={convexClient}>
      <Outlet />
    </Providers>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="font-sans antialiased">
        <div className="root">{children}</div>
        <Scripts />
      </body>
    </html>
  );
}

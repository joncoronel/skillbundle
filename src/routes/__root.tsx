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
import { RootRouteError } from "../lib/route-errors";
import { ogImageMeta } from "../lib/og-meta";
import { SITE_OG_IMAGE } from "@/lib/og/theme";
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
      // The site-wide card (app/opengraph-image.tsx). A page with its own
      // sets these again, and the deepest route's tags win.
      ...ogImageMeta(SITE_OG_IMAGE.url, SITE_OG_IMAGE.alt),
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
      // The files Next serves from app/ by convention, with the tags it adds.
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "icon", href: "/icon.svg", type: "image/svg+xml", sizes: "any" },
      {
        rel: "apple-touch-icon",
        href: "/apple-icon.png",
        type: "image/png",
        sizes: "180x180",
      },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
  }),
  shellComponent: RootDocument,
  component: RootComponent,
  // Only for a failure in the providers themselves: the main and auth
  // layouts have their own (src/lib/route-errors.tsx).
  errorComponent: RootRouteError,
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

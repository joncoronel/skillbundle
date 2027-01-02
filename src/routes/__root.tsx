/// <reference types="vite/client" />
import type { ReactNode } from "react";
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { Providers } from "../providers";
import { RootRouteError } from "../lib/route-errors";
import { ogImageMeta } from "../lib/og-meta";
import { SITE_OG_IMAGE } from "@/lib/og/theme";
import globalsCss from "@/globals.css?url";
import fontsCss from "../fonts.css?url";
import alloWoff2 from "../fonts/allo-latin.woff2?url";
import { RouteAnnouncer } from "../lib/route-announcer";

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient;
}>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Skillpeep" },
      {
        name: "description",
        content: "Find, compare and install skills for AI coding agents",
      },
      { name: "twitter:card", content: "summary_large_image" },
      // The site-wide card (src/routes/(og)/opengraph-image.ts). A page with
      // its own sets these again, and the deepest route's tags win.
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
      // Icons and the web manifest.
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
  return (
    <Providers>
      <Outlet />
    </Providers>
  );
}

// Our own analytics (github.com/joncoronel/analytics), next to OpenPanel. Only
// in the build for the live site: dev and staging visits don't belong in the
// numbers. A plain tag and not `head.scripts`, because the script finds its
// site through `document.currentScript`, which only a tag in the HTML has.
//
// Nothing in this repo answers /hi_/*: a Cloudflare route on skillpeep.dev sends it
// to the analytics Worker, so blockers see no other domain.
const countsVisits =
  import.meta.env.PROD &&
  new URL(import.meta.env.VITE_SITE_URL).host === "skillpeep.dev";

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        {countsVisits && (
          <script defer src="/hi_/a.js" data-site="3533b1350c68" />
        )}
      </head>
      <body className="font-sans antialiased">
        <div className="root">{children}</div>
        <RouteAnnouncer />
        <Scripts />
      </body>
    </html>
  );
}

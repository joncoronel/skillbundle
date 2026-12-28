import type { ReactNode } from "react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
// Our own adapter: the stock TanStack one mangles `//` in query values.
import { NuqsAdapter } from "./shims/nuqs-adapter";
import { ThemeProvider } from "next-themes";
import {
  ToastProvider,
  AnchoredToastProvider,
} from "@/components/ui/cubby-ui/toast/toast";
import { TooltipProvider } from "@/components/ui/cubby-ui/tooltip";
// Starts analytics (screen views) on every page; see the module.
import "./lib/openpanel";
import { TurnstileHost } from "./lib/turnstile";

// The app's provider tree, without a React Query provider:
// setupRouterSsrQueryIntegration in src/router.tsx supplies that, so loaders
// and components share one cache.
//
// Nobody signs in to the public site, so every page can be cached once for
// everyone. The one sign-in is the admin's, on /dev, and Cloudflare
// handles it (docs/architecture.md §3).
export function Providers({
  convexClient,
  children,
}: {
  convexClient: ConvexReactClient;
  children: ReactNode;
}) {
  return (
    <NuqsAdapter>
      <ConvexProvider client={convexClient}>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <ToastProvider position="bottom-right">
            <AnchoredToastProvider>
              <TooltipProvider delay={250} closeDelay={250}>
                {children}
                <TurnstileHost />
              </TooltipProvider>
            </AnchoredToastProvider>
          </ToastProvider>
        </ThemeProvider>
      </ConvexProvider>
    </NuqsAdapter>
  );
}

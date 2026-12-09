import type { ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { ClerkProvider, useAuth } from "@clerk/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import type { ConvexReactClient } from "convex/react";
// Our own adapter: the stock TanStack one mangles `//` in query values.
import { NuqsAdapter } from "./shims/nuqs-adapter";
import { ThemeProvider } from "next-themes";
import {
  ToastProvider,
  AnchoredToastProvider,
} from "@/components/ui/cubby-ui/toast/toast";
import { TooltipProvider } from "@/components/ui/cubby-ui/tooltip";
import { AuthStateSync } from "./lib/auth-gates";
// Starts analytics (screen views) on every page; see the module.
import "./lib/openpanel";
import { TurnstileHost } from "./lib/turnstile";

// The provider tree from app/providers.tsx, minus the React Query provider:
// setupRouterSsrQueryIntegration in src/router.tsx supplies that, so loaders
// and components share one cache.
//
// Clerk runs only in the browser. No server code reads a session, which is
// what lets every page be cached once for everyone.
export function Providers({
  convexClient,
  children,
}: {
  convexClient: ConvexReactClient;
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <NuqsAdapter>
      <ClerkProvider
        publishableKey={process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY!}
        afterSignOutUrl="/sign-in"
        // @clerk/nextjs read these from NEXT_PUBLIC_CLERK_SIGN_*_URL by
        // itself; @clerk/react needs them passed.
        signInUrl={process.env.NEXT_PUBLIC_CLERK_SIGN_IN_URL ?? "/sign-in"}
        signUpUrl={process.env.NEXT_PUBLIC_CLERK_SIGN_UP_URL ?? "/sign-up"}
        // Clerk's own redirects (after sign-in, OAuth callbacks) go through
        // the router instead of a full page load.
        routerPush={(to) => router.navigate({ href: to })}
        routerReplace={(to) => router.navigate({ href: to, replace: true })}
      >
        <AuthStateSync />
        <ConvexProviderWithClerk client={convexClient} useAuth={useAuth}>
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
        </ConvexProviderWithClerk>
      </ClerkProvider>
    </NuqsAdapter>
  );
}

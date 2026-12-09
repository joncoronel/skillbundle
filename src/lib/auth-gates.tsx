import { useEffect, type ReactNode } from "react";
import { redirect, useRouter } from "@tanstack/react-router";
import { useAuth } from "@clerk/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { getSafeRedirectUrl, signInUrl } from "@/components/auth/shared";
import NotFound from "@/app/(main)/not-found";

/**
 * What proxy.ts (Clerk middleware) does on Next, done in the router, since
 * the Start app never reads a session on the server.
 *
 * TanStack's documented pattern ("Authentication" how-to, router context
 * guide): the sign-in state lives in the router context, routes check it in
 * `beforeLoad` and throw `redirect()`, and `router.invalidate()` runs the
 * checks again whenever it changes. Ours is Clerk's browser state, so:
 *
 * - On the server it is always "unknown" and no check fires. That keeps every
 *   page the same for everyone, so they can be cached.
 * - In the browser it becomes known once Clerk loads; `AuthStateSync` then
 *   re-runs the checks, which redirect if needed.
 *
 * These are convenience redirects, not the security boundary (TanStack's docs
 * say the same of `beforeLoad`). Everything private comes from Convex
 * functions that check the caller (`assertAdmin`, bundle ownership) or from
 * server functions that verify a Clerk token (src/server/settings.ts).
 */

export type AuthState = { status: "unknown" | "signedIn" | "signedOut" };

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    /** Has an auth check in `beforeLoad`: re-run when sign-in changes. */
    authGuard?: boolean;
  }
}

type GuardArgs = {
  context: { auth: AuthState };
  location: { href: string };
};

/** `beforeLoad` for /settings and /dev: signed out goes to sign-in, then
 *  back here. */
export function requireSignIn({ context, location }: GuardArgs) {
  if (context.auth.status === "signedOut") {
    throw redirect({ href: signInUrl(location.href), replace: true });
  }
}

/** `beforeLoad` for /sign-in, /sign-up and the reset page: signed in goes
 *  where the form would send you (`redirect_url`, else home). proxy.ts always
 *  sent you home; following `redirect_url` instead means that signing in on
 *  the page, which also re-runs this check, agrees with the form's own
 *  redirect rather than racing it to a different page. */
export function redirectIfSignedIn({
  context,
  search,
}: {
  context: { auth: AuthState };
  search: Record<string, unknown>;
}) {
  if (context.auth.status === "signedIn") {
    const to = search.redirect_url;
    throw redirect({
      href: getSafeRedirectUrl(typeof to === "string" ? to : null),
      replace: true,
    });
  }
}

/** Copies Clerk's state into the router context and re-runs the checks when
 *  it changes. Mounted once, inside ClerkProvider. */
export function AuthStateSync() {
  const { isLoaded, isSignedIn } = useAuth();
  const router = useRouter();
  useEffect(() => {
    const status = !isLoaded
      ? "unknown"
      : isSignedIn
        ? "signedIn"
        : "signedOut";
    const { context } = router.options;
    if (context.auth.status === status) return;
    // What <RouterProvider context={...}> does with a new context; Start
    // renders the provider itself, so we call it directly.
    router.update({
      ...router.options,
      context: { ...context, auth: { status } },
    });
    // Every route's `beforeLoad` runs again; only guarded routes' loaders
    // are marked stale, so other pages refetch nothing.
    void router.invalidate({ filter: (m) => m.staticData?.authGuard === true });
  }, [isLoaded, isSignedIn, router]);
  return null;
}

/** What a guarded page renders: its shell until Clerk says you're signed in
 *  (the redirect above handles signed out). */
export function SignedInOnly({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback: ReactNode;
}) {
  const { isLoaded, isSignedIn } = useAuth();
  return isLoaded && isSignedIn ? children : fallback;
}

/** /dev pages: what Next's `verifyAdmin()` does. A signed-in non-admin gets
 *  the site's 404 ("Not in the index.") in place of the whole page, heading
 *  included, so the route doesn't admit it exists (e2e/authenticated/
 *  dev.spec.ts guards this). `fallback` is the page's shell while the check
 *  runs, as Next streamed the header and a skeleton first. Convex enforces
 *  it anyway (`assertAdmin` in convex/devStats.ts). */
export function AdminOnly({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback: ReactNode;
}) {
  const { data: admin } = useQuery(convexQuery(api.devStats.isAdmin, {}));
  if (admin === undefined) return fallback;
  if (!admin) return <NotFound />;
  return children;
}

import { useEffect, type ReactNode } from "react";
import { useLocation, useRouter } from "@tanstack/react-router";
import {
  ClerkFailed,
  ClerkProvider,
  SignIn,
  UserButton,
  useAuth,
} from "@clerk/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { useConvex, useConvexAuth } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { api } from "@convex/_generated/api";
import NotFound from "@/pages/not-found";

/**
 * The admin sign-in for /dev, and the only place Clerk runs. The /dev layout
 * route loads this file lazily, so no public page downloads Clerk.
 *
 * It signs in the app's own Convex client, so queries through React Query and
 * through `convex/react` both carry the token while /dev is open.
 *
 * This is display only. Every query and action behind it calls `assertAdmin`
 * in Convex (convex/devStats.ts), which is the real boundary.
 */
export default function DevAuth({ children }: { children: ReactNode }) {
  const router = useRouter();
  return (
    <ClerkProvider
      publishableKey={import.meta.env.VITE_CLERK_PUBLISHABLE_KEY!}
      afterSignOutUrl="/"
      signInUrl="/dev"
      routerPush={(to) => router.navigate({ href: to })}
      routerReplace={(to) => router.navigate({ href: to, replace: true })}
    >
      <ClerkFailed>
        <Problem>
          The sign-in service didn&apos;t load. Turn off any content blocker for
          this page, then reload.
        </Problem>
      </ClerkFailed>
      <ConvexAuth>
        <AdminGate>{children}</AdminGate>
      </ConvexAuth>
    </ClerkProvider>
  );
}

/** Keyed on the user, so signing in starts Convex's auth over as "loading".
 *  Without it Convex briefly reports the new session as refused. */
function ConvexAuth({ children }: { children: ReactNode }) {
  const convex = useConvex();
  const { userId } = useAuth();
  return (
    <ConvexProviderWithClerk
      key={userId ?? "signed-out"}
      client={convex}
      useAuth={useAuth}
    >
      {children}
    </ConvexProviderWithClerk>
  );
}

const ADMIN_MODULES = ["devStats:", "heldSources:"];

/** The admin queries, which React Query would keep subscribed for a while after
 *  the page is gone. */
function isAdminQuery({ queryKey }: { queryKey: readonly unknown[] }) {
  const [kind, name] = queryKey;
  return (
    kind === "convexQuery" &&
    typeof name === "string" &&
    ADMIN_MODULES.some((module) => name.startsWith(module))
  );
}

function AdminGate({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const { isLoaded, isSignedIn } = useAuth();
  const pathname = useLocation({ select: (l) => l.pathname });
  const queryClient = useQueryClient();
  const { data: admin, isError } = useQuery({
    ...convexQuery(api.devStats.isAdmin, isAuthenticated ? {} : "skip"),
    enabled: isAuthenticated,
  });

  // Runs before the provider above clears the token, so nothing asks Convex
  // for admin data without one.
  useEffect(
    () => () => queryClient.removeQueries({ predicate: isAdminQuery }),
    [queryClient],
  );

  if (!isLoaded) return null;
  if (!isSignedIn) {
    return (
      <div className="flex justify-center px-4 py-20">
        <SignIn
          routing="hash"
          // An unknown login must not create an account.
          withSignUp={false}
          transferable={false}
          fallbackRedirectUrl={pathname}
          appearance={{ elements: { footerAction: { display: "none" } } }}
        />
      </div>
    );
  }
  if (isLoading) return null;

  // Signed in from here on, so every outcome offers a way to sign out.
  let content: ReactNode = null;
  if (!isAuthenticated) {
    content = (
      <Problem>
        You&apos;re signed in, but Convex refused the session. Check
        CLERK_JWT_ISSUER_DOMAIN on this deployment, or sign out and try again.
      </Problem>
    );
  } else if (isError) {
    content = (
      <Problem>
        Couldn&apos;t check for admin access. Reload to try again.
      </Problem>
    );
  } else if (admin !== undefined) {
    content = admin ? children : <NotFound />;
  }
  return (
    <>
      <div className="mx-auto flex max-w-6xl justify-end px-4 pt-4">
        <UserButton />
      </div>
      {content}
    </>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="mx-auto max-w-md px-4 py-20 text-center text-sm text-muted-foreground"
    >
      {children}
    </p>
  );
}

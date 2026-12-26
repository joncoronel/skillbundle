import type { ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { ClerkProvider, SignIn, UserButton, useAuth } from "@clerk/react";
import { useQuery } from "@tanstack/react-query";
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
  const convex = useConvex();
  return (
    <ClerkProvider
      publishableKey={import.meta.env.VITE_CLERK_PUBLISHABLE_KEY!}
      afterSignOutUrl="/"
      signInUrl="/dev"
      routerPush={(to) => router.navigate({ href: to })}
      routerReplace={(to) => router.navigate({ href: to, replace: true })}
    >
      <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
        <AdminGate>{children}</AdminGate>
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}

function AdminGate({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const { isLoaded, isSignedIn } = useAuth();
  const { data: admin } = useQuery({
    ...convexQuery(api.devStats.isAdmin, isAuthenticated ? {} : "skip"),
    enabled: isAuthenticated,
  });

  if (isLoaded && !isSignedIn) {
    return (
      <div className="flex justify-center px-4 py-20">
        <SignIn
          routing="hash"
          // An unknown login must not create an account.
          withSignUp={false}
          transferable={false}
          fallbackRedirectUrl="/dev"
          appearance={{ elements: { footerAction: { display: "none" } } }}
        />
      </div>
    );
  }
  if (isLoading || !isAuthenticated || admin === undefined) return null;
  if (!admin) return <NotFound />;
  return (
    <>
      <div className="mx-auto flex max-w-6xl justify-end px-4 pt-4">
        <UserButton />
      </div>
      {children}
    </>
  );
}

import { createFileRoute } from "@tanstack/react-router";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { DevDashboardContent } from "@/app/(main)/dev/dev-dashboard-content";
import { requireSignIn, SignedInOnly } from "~/lib/auth-gates";
import { staticPageCacheHeaders } from "~/server/cache-headers";

/**
 * The admin sync monitor (app/(main)/dev/page.tsx on Next). Next checked
 * admin on the server (verifyAdmin); here the dashboard's own `isAdmin` check
 * shows "no access" to non-admins, and every query behind it calls
 * `assertAdmin` in Convex, which is the real boundary.
 */
export const Route = createFileRoute("/_main/dev/")({
  staticData: { authGuard: true },
  beforeLoad: requireSignIn,
  headers: () => staticPageCacheHeaders(),
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: DevPage,
});

function DevPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-12 pb-20">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">
          Skill Sync Monitor
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Monitor sync pipeline health, view errors, and trigger actions.
        </p>
      </div>
      <SignedInOnly fallback={<DashboardSkeleton />}>
        <DevDashboardContent />
      </SignedInOnly>
    </div>
  );
}

/** Same blocks as DashboardSkeleton in the Next page (which can't export it). */
function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {Array.from({ length: 7 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-96 rounded-xl" />
      <Skeleton className="h-40 rounded-xl" />
    </div>
  );
}

import { createFileRoute } from "@tanstack/react-router";
import { DevDashboardContent } from "@/pages/dev/dev-dashboard-content";
import type { ReactNode } from "react";

/**
 * The admin sync monitor. The /dev layout (route.tsx) handles sign-in; every
 * query behind this calls `assertAdmin` in Convex, which is the real boundary.
 */
export const Route = createFileRoute("/_main/dev/")({
  component: DevPage,
});

function DevPage() {
  return (
    <DevFrame>
      <DevDashboardContent />
    </DevFrame>
  );
}

/** The page's heading and width. */
function DevFrame({ children }: { children: ReactNode }) {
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
      {children}
    </div>
  );
}

import type { ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { AddSkillForm } from "@/app/(main)/dev/add-skill/add-skill-form";
import { AdminOnly, requireSignIn, SignedInOnly } from "~/lib/auth-gates";
import { staticPageCacheHeaders } from "~/server/cache-headers";

/** Admin add-skill (app/(main)/dev/add-skill/page.tsx on Next). Convex's
 *  admin check behind the form is the boundary; `AdminOnly` shows others the
 *  site's 404, as Next did. */
export const Route = createFileRoute("/_main/dev/add-skill")({
  staticData: { authGuard: true },
  beforeLoad: requireSignIn,
  headers: () => staticPageCacheHeaders(),
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: AddSkillPage,
});

function AddSkillPage() {
  const shell = (
    <AddSkillFrame>
      <Skeleton className="h-40 rounded-xl" />
    </AddSkillFrame>
  );
  return (
    <SignedInOnly fallback={shell}>
      <AdminOnly fallback={shell}>
        <AddSkillFrame>
          <AddSkillForm />
        </AddSkillFrame>
      </AdminOnly>
    </SignedInOnly>
  );
}

/** The page's heading and width, as on Next. */
function AddSkillFrame({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl px-4 pt-12 pb-20">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">
          Add Skill Manually
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Insert a skill into the catalog by hand: one skills.sh lists but the
          leaderboard feed missed, or one that only exists in a GitHub repo.
          Admin-only.
        </p>
      </div>
      {children}
    </div>
  );
}

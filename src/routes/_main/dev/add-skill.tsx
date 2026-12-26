import type { ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AddSkillForm } from "@/pages/dev/add-skill/add-skill-form";

/** Admin add-skill. Convex's admin check behind the form is the boundary; the
 *  /dev layout (route.tsx) handles sign-in. */
export const Route = createFileRoute("/_main/dev/add-skill")({
  component: AddSkillPage,
});

function AddSkillPage() {
  return (
    <AddSkillFrame>
      <AddSkillForm />
    </AddSkillFrame>
  );
}

/** The page's heading and width. */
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

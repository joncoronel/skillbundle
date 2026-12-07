import "server-only";
import { notFound } from "next/navigation";
import {
  SkillCopiesLive,
  SkillCopiesSkeleton,
} from "@/components/skill-copies-live";
import {
  copyCount,
  hasSkillCopies,
  loadSkill,
  loadSkillRelations,
} from "@/lib/skill-cache";

/**
 * The Copies tab's body.
 *
 * One ranked set out of three sources the query returns separately: the skill
 * you are on, aliases (the same GitHub repo under another name, before or
 * after a rename), and forks (a different repo publishing identical content).
 * Including the current skill is what makes the ranking answer a question:
 * without it the list shows ten numbers and no way to place your own.
 *
 * The cached page only decides WHETHER this tab exists and how many rows to
 * sketch. The ranked list itself, with its install counts, loads in the
 * browser (components/skill-copies-live.tsx says why).
 */
export async function SkillCopiesTab({
  source,
  skillId,
}: {
  source: string;
  skillId: string;
}) {
  const [skill, relations] = await Promise.all([
    loadSkill(source, skillId),
    loadSkillRelations(source, skillId),
  ]);
  if (!skill) notFound();

  const { copies } = relations;
  // The TAB is conditional but the ROUTE was not, so every skill without
  // copies still served this page: one row ranking the skill against itself,
  // under a strip where no tab was marked current. Same predicate the strip
  // uses, so the two cannot disagree.
  if (!hasSkillCopies(copies)) notFound();

  return (
    <SkillCopiesLive
      source={source}
      skillId={skillId}
      rows={1 + copyCount(copies)}
    />
  );
}

/** Suspense fallback and `loading.tsx` body for the Copies tab. */
export function SkillCopiesTabSkeleton() {
  return <SkillCopiesSkeleton />;
}

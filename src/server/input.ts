import type { SkillRef } from "@/lib/catalog-types";

/** Checks on what a browser sends to a server function. */
export function text(input: unknown, max = 300): string {
  if (typeof input !== "string" || input.length === 0 || input.length > max)
    throw new Error("invalid input");
  return input;
}

export function skillRef(input: SkillRef): SkillRef {
  return { source: text(input?.source), skillId: text(input?.skillId) };
}

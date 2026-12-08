import type { SkillTab } from "@/lib/skill-urls";

/**
 * Per-tab wording for the skill tab routes: the word in the <title>, the meta
 * description, and the error boundary's label. Shared by the Next routes
 * (lib/skill-tab-route.tsx) and the TanStack Start ones (src/routes).
 */
export const TAB_COPY: Record<
  Exclude<SkillTab, "overview">,
  { suffix: string; description: (name: string) => string; errorLabel: string }
> = {
  // `suffix` is the tab's word in the <title>. See skillTabTitle: the owner
  // rides along in parentheses, because a tab title collides exactly as hard
  // as an Overview does (56 pages would otherwise all be "skill-creator
  // history | SkillBundle"). The tabs are robots-disallowed today, so this is
  // insurance for if that ever changes rather than a live win.
  history: {
    suffix: "history",
    description: (name) =>
      `Every change SkillBundle has recorded to ${name}'s skill file.`,
    errorLabel: "this skill's history",
  },
  stats: {
    suffix: "stats",
    description: (name) =>
      `Install count and daily install history for ${name}, recorded once a day.`,
    errorLabel: "this skill's stats",
  },
  security: {
    suffix: "security",
    description: (name) =>
      `Security audit verdicts for ${name} from skills.sh's audit partners.`,
    errorLabel: "this skill's security audits",
  },
  copies: {
    suffix: "copies",
    description: (name) =>
      `Every repo publishing ${name}'s content, ranked by install count.`,
    errorLabel: "this skill's copies",
  },
};

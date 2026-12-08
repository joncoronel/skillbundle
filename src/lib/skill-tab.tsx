import type { ReactNode } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { useSuspenseQuery } from "@tanstack/react-query";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import { TAB_COPY } from "@/lib/skill-tab-copy";
import { skillTabTitle } from "@/lib/seo";
import { skillHref, skillTabHref, type SkillTab } from "@/lib/skill-urls";
import { SITE_URL } from "@/lib/site-url";
import { skillPageQuery } from "./skill-page-query";

/**
 * What the four skill tab routes (history, stats, security, copies) share.
 * Every tab reads the same cached server call as the Overview and the layout
 * (src/server/skill-page.ts), so switching tabs never fetches anything new:
 * the layout's loader already has it.
 */

type Tab = Exclude<SkillTab, "overview">;
type Params = { org: string; repo: string; skillId: string };

/** The loader body: make sure the page data is there, return the name for
 *  the <title>. The layout throws notFound for a missing skill. */
export async function loadSkillTab(queryClient: QueryClient, p: Params) {
  const data = await queryClient.ensureQueryData(
    skillPageQuery(`${p.org}/${p.repo}`, p.skillId),
  );
  return data ? { name: data.skill.name } : null;
}

/** `<head>` for a tab, matching skillTabMetadata on Next. */
export function skillTabHead(
  tab: Tab,
  p: Params,
  loaderData: { name: string } | null | undefined,
) {
  if (!loaderData) return {};
  const source = `${p.org}/${p.repo}`;
  const title = skillTabTitle(loaderData.name, source, TAB_COPY[tab].suffix);
  const description = TAB_COPY[tab].description(loaderData.name);
  const url = `${SITE_URL}${skillTabHref(skillHref(source, p.skillId), tab)}`;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "article" },
      { property: "og:url", content: url },
    ],
    links: [{ rel: "canonical", href: url }],
  };
}

/** The page data inside a tab component. Never null here: the layout route
 *  already turned a missing skill into a 404. */
export function useSkillTabData(p: Params) {
  const source = `${p.org}/${p.repo}`;
  const { data } = useSuspenseQuery(skillPageQuery(source, p.skillId));
  return { source, data: data! };
}

/** The error boundary every tab body sits in, as on Next (SkillTabPage). */
export function SkillTabBoundary({
  tab,
  children,
}: {
  tab: Tab;
  children: ReactNode;
}) {
  return (
    <DataErrorBoundary label={TAB_COPY[tab].errorLabel}>
      {children}
    </DataErrorBoundary>
  );
}

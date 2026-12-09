import { useMemo, type ReactNode } from "react";
import Link from "@/components/link";
import type { QueryClient } from "@tanstack/react-query";
import { useSuspenseQuery } from "@tanstack/react-query";
import { notFound, Outlet, useRouterState } from "@tanstack/react-router";
import { GithubIcon, GlobalSearchIcon } from "@hugeicons/core-free-icons";
import {
  SkillMasthead,
  SkillMastheadSkeleton,
} from "@/components/skill-masthead";
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/cubby-ui/breadcrumbs";
import {
  LAYOUT_VARS,
  SkillDetailBodyView,
} from "@/components/skill-detail-page";
import {
  SkillHistoryTabSkeleton,
  SkillHistoryTabView,
} from "@/components/skill-history-tab";
import {
  SkillStatsTabSkeleton,
  SkillStatsTabView,
} from "@/components/skill-stats-tab";
import {
  SkillSecurityTabSkeleton,
  SkillSecurityTabView,
} from "@/components/skill-security-tab";
import {
  SkillCopiesLive,
  SkillCopiesSkeleton,
} from "@/components/skill-copies-live";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import { SkillDetailPageLoading } from "@/components/skill-detail-page";
import { copyCount, hasSkillCopies } from "@/lib/skill-copies";
import { skillPageTag } from "@/lib/cache-tags";
import {
  buildSkillInstallCommand,
  uncoveredReason,
} from "@/lib/install-commands";
import { TAB_COPY } from "@/lib/skill-tab-copy";
import { skillPageDescription, skillPageTitle, skillTabTitle } from "@/lib/seo";
import {
  isGitHubSource,
  skillHref,
  skillTabHref,
  type SkillTab,
} from "@/lib/skill-urls";
import { SITE_URL } from "@/lib/site-url";
import { ogImageMeta } from "./og-meta";
import { skillPageCacheHeaders } from "../server/cache-headers";
import { hastToPreHighlighted } from "./hast-to-react";
import { skillPageQuery } from "./skill-page-query";

/**
 * Everything a skill page's routes do, for both URL shapes:
 *
 *   /$org/$repo/$skillId/...   GitHub skills, source "org/repo"
 *   /site/$source/$skillId/... well-known skills, source "example.com"
 *
 * The route files under src/routes only turn their params into a
 * `SkillRef` and pick a breadcrumb. As on Next, where the two trees share
 * components/skill-detail-page.tsx and lib/skill-tab-route.tsx.
 *
 * All of it reads ONE cached server call (src/server/skill-page.ts) through
 * React Query: the layout's loader fetches it, and the Overview and every tab
 * read the same entry, so switching tabs fetches nothing.
 */

export type SkillRef = { source: string; skillId: string };
type Tab = Exclude<SkillTab, "overview">;

// ── Layout: masthead (breadcrumb, h1, tab strip) above every tab ────────────

/** The layout loader. A missing skill is a 404 for every tab under it. */
export async function loadSkillLayout(qc: QueryClient, ref: SkillRef) {
  const data = await qc.ensureQueryData(
    skillPageQuery(ref.source, ref.skillId),
  );
  if (!data) throw notFound();
  return { starsFailed: data.starsFailed };
}

/** Cache headers for the page: a week, or an hour when the star count
 *  failed (see src/server/cache-headers.ts). */
export function skillLayoutHeaders(
  ref: SkillRef,
  loaderData: { starsFailed: boolean } | undefined,
) {
  return skillPageCacheHeaders(skillPageTag(ref.source, ref.skillId), {
    short: loaderData?.starsFailed ?? false,
  });
}

/** Breadcrumb trail above the h1: `[label, href]` pairs after Home, then the
 *  skill id. The crumbs are client-side links (the listing pages are ported);
 *  Home stays a plain <a> until the home page is. */
export type Crumbs = [label: string, href: string][];

function Frame({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-6xl px-4 pt-12 pb-24">{children}</div>;
}

/**
 * The layout's loading state on a client navigation into a skill. While the
 * layout's data loads, TanStack shows only this, not the tab's own
 * `pendingComponent`, so it carries the tab body's skeleton too, picked from
 * the destination URL (`location` is the pending one during a navigation).
 * On Next the masthead skeleton and the tab segment's `loading.tsx` showed
 * together; e2e/instant-navigation.spec.ts guards the Overview case.
 */
export function SkillLayoutPending() {
  const tab = useRouterState({
    select: (s) => s.location.pathname.split("/").at(-1),
  });
  return (
    <Frame>
      <SkillMastheadSkeleton />
      {tab === "history" ? (
        <SkillHistoryTabSkeleton />
      ) : tab === "stats" ? (
        <SkillStatsTabSkeleton />
      ) : tab === "security" ? (
        <SkillSecurityTabSkeleton />
      ) : tab === "copies" ? (
        <SkillCopiesSkeleton />
      ) : (
        <SkillDetailPageLoading />
      )}
    </Frame>
  );
}

export function SkillLayout({
  skillRef: ref,
  crumbs,
}: {
  skillRef: SkillRef;
  crumbs: Crumbs;
}) {
  const { data } = useSuspenseQuery(skillPageQuery(ref.source, ref.skillId));
  if (!data) return null;
  return (
    <Frame>
      <SkillMasthead
        skillId={ref.skillId}
        base={skillHref(ref.source, ref.skillId)}
        hasCopies={hasSkillCopies(data.relations.copies)}
        breadcrumb={
          <Breadcrumb size="sm" className="mb-6">
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink render={<a href="/" />}>Home</BreadcrumbLink>
              </BreadcrumbItem>
              {crumbs.map(([label, href]) => (
                <Crumb key={href} label={label} href={href} />
              ))}
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{ref.skillId}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
      />
      <Outlet />
    </Frame>
  );
}

function Crumb({ label, href }: { label: string; href: string }) {
  return (
    <>
      <BreadcrumbSeparator />
      <BreadcrumbItem>
        <BreadcrumbLink render={<Link href={href} />}>{label}</BreadcrumbLink>
      </BreadcrumbItem>
    </>
  );
}

// ── Overview ─────────────────────────────────────────────────────────────

export async function loadSkillOverview(qc: QueryClient, ref: SkillRef) {
  const data = await qc.ensureQueryData(
    skillPageQuery(ref.source, ref.skillId),
  );
  return data
    ? {
        name: data.skill.name,
        installs: data.skill.installs,
        description: data.skill.description,
        isGitHubOnly: data.skill.isGitHubOnly,
      }
    : null;
}

/** `<head>` for the Overview, matching skillTabMetadata("overview") on Next. */
export function skillOverviewHead(
  ref: SkillRef,
  loaderData: Awaited<ReturnType<typeof loadSkillOverview>> | undefined,
) {
  if (!loaderData) return {};
  const title = skillPageTitle(loaderData.name, ref.source);
  const description = skillPageDescription(
    loaderData.name,
    ref.source,
    loaderData.installs,
    loaderData.description,
  );
  const url = `${SITE_URL}${skillHref(ref.source, ref.skillId)}`;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "article" },
      { property: "og:url", content: url },
      ...skillOgImageMeta(ref),
      ...(loaderData.isGitHubOnly
        ? [{ name: "robots", content: "noindex, follow" }]
        : []),
    ],
    links: [{ rel: "canonical", href: url }],
  };
}

export function SkillOverview({ skillRef: ref }: { skillRef: SkillRef }) {
  const { source, skillId } = ref;
  const { data } = useSuspenseQuery(skillPageQuery(source, skillId));
  const preHighlighted = useMemo(
    () => hastToPreHighlighted(data?.preHighlighted),
    [data?.preHighlighted],
  );
  if (!data) return null;

  // GitHub skills link to their repo, well-known ones to their site (the two
  // Next pages passed these as props).
  const github = isGitHubSource(source);
  return (
    <div className="mt-8" style={LAYOUT_VARS}>
      <DataErrorBoundary label="this skill">
        <SkillDetailBodyView
          source={source}
          skillId={skillId}
          installCommand={buildSkillInstallCommand(
            source,
            skillId,
            data.wellKnown,
          )}
          noCommandReason={uncoveredReason(source, data.wellKnown)}
          externalUrl={
            github ? `https://github.com/${source}` : `https://${source}`
          }
          externalIcon={github ? GithubIcon : GlobalSearchIcon}
          externalLabel={source}
          skill={data.skill}
          audits={data.audits}
          copies={data.relations.copies}
          stars={data.stars}
          preHighlighted={preHighlighted}
        />
      </DataErrorBoundary>
    </div>
  );
}

// ── Tabs ─────────────────────────────────────────────────────────────────

/** Tab loader: the data is already there from the layout; returns the name
 *  for the <title>. Copies also 404s for a skill without copies, with the
 *  same predicate as the tab strip, so the two can't disagree. */
export async function loadSkillTab(qc: QueryClient, ref: SkillRef, tab: Tab) {
  const data = await qc.ensureQueryData(
    skillPageQuery(ref.source, ref.skillId),
  );
  if (!data) return null;
  if (tab === "copies" && !hasSkillCopies(data.relations.copies))
    throw notFound();
  return { name: data.skill.name };
}

/** `<head>` for a tab, matching skillTabMetadata on Next. */
export function skillTabHead(
  tab: Tab,
  ref: SkillRef,
  loaderData: { name: string } | null | undefined,
) {
  if (!loaderData) return {};
  const title = skillTabTitle(
    loaderData.name,
    ref.source,
    TAB_COPY[tab].suffix,
  );
  const description = TAB_COPY[tab].description(loaderData.name);
  const url = `${SITE_URL}${skillTabHref(skillHref(ref.source, ref.skillId), tab)}`;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "article" },
      { property: "og:url", content: url },
      ...skillOgImageMeta(ref),
    ],
    links: [{ rel: "canonical", href: url }],
  };
}

/** One tab's body, inside the same error boundary Next's SkillTabPage uses. */
export function SkillTabBody({
  tab,
  skillRef: ref,
}: {
  tab: Tab;
  skillRef: SkillRef;
}) {
  const { source, skillId } = ref;
  // Never null here: the layout already turned a missing skill into a 404.
  const data = useSuspenseQuery(skillPageQuery(source, skillId)).data!;
  const isGitHubOnly = data.skill.isGitHubOnly ?? false;
  return (
    <DataErrorBoundary label={TAB_COPY[tab].errorLabel}>
      {tab === "history" ? (
        <SkillHistoryTabView
          source={source}
          skillId={skillId}
          name={data.skill.name}
          versions={data.relations.versions}
        />
      ) : tab === "stats" ? (
        <SkillStatsTabView
          source={source}
          skillId={skillId}
          isGitHubOnly={isGitHubOnly}
        />
      ) : tab === "security" ? (
        <SkillSecurityTabView
          source={source}
          skillId={skillId}
          isGitHubOnly={isGitHubOnly}
          audits={data.audits}
        />
      ) : (
        // The ranked list and its install counts load in the browser
        // (components/skill-copies-live.tsx says why).
        <SkillCopiesLive
          source={source}
          skillId={skillId}
          rows={1 + copyCount(data.relations.copies)}
        />
      )}
    </DataErrorBoundary>
  );
}

/** The skill card (src/routes/(og)/), on the Overview and every tab, as
 *  `skillTabMetadata` carries it to the tabs on Next. */
function skillOgImageMeta(ref: SkillRef) {
  return ogImageMeta(
    `${skillHref(ref.source, ref.skillId)}/opengraph-image`,
    "Skill on SkillBundle",
  );
}

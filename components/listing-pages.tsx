import Link from "next/link";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { GithubIcon } from "@hugeicons/core-free-icons";
import { JsonLd } from "@/components/json-ld";
import { breadcrumbLd } from "@/lib/structured-data";
import { Button } from "@/components/ui/cubby-ui/button";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/cubby-ui/breadcrumbs";
import { cn, formatInstalls } from "@/lib/utils";
import {
  LISTING_TITLE_SCALE,
  rowPositionClassName,
} from "@/lib/listing-styles";
import { LinkPending } from "@/components/link-pending";
import { CatalogSkillList } from "@/components/catalog-skill-list";
import {
  InstallCommandBlock,
  InstallCommandBlockSkeleton,
  InstallCommandUnavailable,
} from "@/components/install-command-block";
import {
  buildSourceInstallCommand,
  uncoveredReason,
  type WellKnownIndexes,
} from "@/lib/install-commands";
import { ownerHref, sourceHref } from "@/lib/skill-urls";

/**
 * The markup of the three listing pages, given their data: an org's repos
 * (`/[org]`), a repo's skills (`/[org]/[repo]`) and a well-known site's skills
 * (`/site/[source]`). Split out of the Next pages so the TanStack Start routes
 * (src/routes, migration branch) render the same thing. The Next pages keep
 * their own loading and Suspense layout; see their headers for why the header
 * and the list are separate boundaries there.
 *
 * Every skeleton here is drawn to the resolved layout, so nothing shifts when
 * the data lands. Change a view, change its skeleton in the same commit.
 */

type OrgRepo = {
  source: string;
  repo: string;
  skillCount: number;
  totalInstalls: number;
};
type SourceSkills = Parameters<typeof CatalogSkillList>[0]["skills"];

// ── Shared bits ───────────────────────────────────────────────────────────

function HomeCrumb() {
  return (
    <BreadcrumbItem>
      <BreadcrumbLink render={<Link href="/" />}>Home</BreadcrumbLink>
    </BreadcrumbItem>
  );
}

function ListMeta({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 text-sm text-muted-foreground tabular-nums">
      {children}
    </div>
  );
}

function ExternalButton({
  href,
  icon,
  children,
}: {
  href: string;
  icon: IconSvgElement;
  children: React.ReactNode;
}) {
  return (
    <div className="ml-auto">
      <Button
        variant="outline"
        size="sm"
        nativeButton={false}
        render={<a href={href} target="_blank" rel="noopener noreferrer" />}
        leadingIcon={
          <HugeiconsIcon icon={icon} strokeWidth={2} className="size-3.5" />
        }
      >
        {children}
      </Button>
    </div>
  );
}

function SkeletonRows({
  count,
  children,
}: {
  count: number;
  children: React.ReactNode;
}) {
  return (
    <div className="grid">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className={cn(
            "rounded-2xl border bg-card py-3 dark:border-border/50",
            rowPositionClassName(i, count),
          )}
        >
          <div className="flex items-center gap-3 px-4">
            {children}
            <div className="ml-auto shrink-0">
              <Skeleton className="h-3 w-12" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Org: /[org] ───────────────────────────────────────────────────────────

export function OrgHeaderView({ org }: { org: string }) {
  return (
    <>
      {/* Mirrors the visible trail below it, which is what Google asks for —
          a BreadcrumbList that disagrees with the page is ignored. Both are
          built from the same params, so they cannot drift. */}
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          { name: org, path: ownerHref(org) },
        ])}
      />
      <Breadcrumb size="sm" className="mb-8">
        <BreadcrumbList>
          <HomeCrumb />
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{org}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <h1 className={cn(LISTING_TITLE_SCALE, "mb-6")}>{org}</h1>
    </>
  );
}

export function OrgHeaderSkeleton() {
  return (
    <>
      {/* Built from the real breadcrumb primitives, not hand-drawn bars, so
          the separator matches the chevron the resolved header renders.
          "Home" is a static literal, so it is real content rather than a
          placeholder; only the URL-dependent crumb is a Skeleton. */}
      <Breadcrumb size="sm" className="mb-8">
        <BreadcrumbList>
          <HomeCrumb />
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <Skeleton className="h-4 w-28" />
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      {/* Same font-size/leading as the real h1 so the swap doesn't shift the
          list below it. */}
      <div className={cn("mb-6", LISTING_TITLE_SCALE)}>
        <Skeleton className="h-[1em] w-64 max-w-full" />
      </div>
    </>
  );
}

export function OrgListView({
  org,
  repos,
  totalSkillCount,
  totalInstalls,
}: {
  org: string;
  repos: OrgRepo[];
  totalSkillCount: number;
  totalInstalls: number;
}) {
  return (
    <>
      <div className="mb-12 flex flex-wrap items-center gap-x-4 gap-y-3">
        <ListMeta>
          <span>
            {repos.length} repositor{repos.length === 1 ? "y" : "ies"}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {totalSkillCount} skill{totalSkillCount === 1 ? "" : "s"}
          </span>
          <span aria-hidden="true">·</span>
          <span>{formatInstalls(totalInstalls)} installs</span>
        </ListMeta>
        <ExternalButton href={`https://github.com/${org}`} icon={GithubIcon}>
          View on GitHub
        </ExternalButton>
      </div>

      <div className="mb-2 flex items-center justify-between px-4 text-xs font-medium text-muted-foreground">
        <span>Source</span>
        <span>Installs</span>
      </div>

      <div className="grid">
        {repos.map((repo, i) => (
          <div
            key={repo.source}
            className={cn(
              "rounded-2xl border bg-card py-3 dark:border-border/50",
              rowPositionClassName(i, repos.length),
            )}
          >
            <div className="flex items-center gap-3 px-4">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <Link
                  href={`/${repo.source}`}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold hover:underline"
                >
                  <span>{repo.repo}</span>
                  <LinkPending />
                </Link>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {repo.skillCount} skill{repo.skillCount === 1 ? "" : "s"}
                </span>
              </div>
              <div className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                {formatInstalls(repo.totalInstalls)}
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

export function OrgListSkeleton() {
  return (
    <>
      <div className="mb-12 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex items-center gap-3 text-sm">
          <Skeleton className="h-4 w-28" />
          <span aria-hidden="true" className="text-muted-foreground">
            ·
          </span>
          <Skeleton className="h-4 w-20" />
          <span aria-hidden="true" className="text-muted-foreground">
            ·
          </span>
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="ml-auto">
          <Skeleton className="h-8 w-32 rounded-lg" />
        </div>
      </div>

      <div className="mb-2 flex items-center justify-between px-4 text-xs font-medium text-muted-foreground">
        <span>Source</span>
        <span>Installs</span>
      </div>

      <SkeletonRows count={6}>
        <div className="flex min-w-0 items-baseline gap-x-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-3 w-12" />
        </div>
      </SkeletonRows>
    </>
  );
}

// ── Repo: /[org]/[repo] ───────────────────────────────────────────────────

export function RepoHeaderView({ org, repo }: { org: string; repo: string }) {
  const installCommand = buildSourceInstallCommand(`${org}/${repo}`, {});
  return (
    <>
      {/* Mirrors the visible trail below it — see the note on the org page. */}
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          { name: org, path: ownerHref(org) },
          { name: repo, path: sourceHref(`${org}/${repo}`) },
        ])}
      />
      <Breadcrumb size="sm" className="mb-8">
        <BreadcrumbList>
          <HomeCrumb />
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link href={`/${org}`} />}>
              {org}
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{repo}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <h1 className={cn(LISTING_TITLE_SCALE, "mb-6")}>
        <span className="text-muted-foreground/70">{org}/</span>
        <wbr />
        <span>{repo}</span>
      </h1>

      {/* The whole-repo command, which is what the CLI does when `--skill` is
          omitted: it lists every skill in the repo and asks which to install.
          It depends on the URL alone, so it resolves with the title instead of
          waiting on Convex. `installCommand` is null only for a source that
          cannot be a GitHub repo, which is a URL the list 404s on anyway. */}
      {installCommand && (
        <InstallCommandBlock command={installCommand} className="mb-8" />
      )}
    </>
  );
}

export function RepoHeaderSkeleton() {
  return (
    <>
      <Breadcrumb size="sm" className="mb-8">
        <BreadcrumbList>
          <HomeCrumb />
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <Skeleton className="h-4 w-20" />
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <Skeleton className="h-4 w-24" />
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <div className={cn("mb-6", LISTING_TITLE_SCALE)}>
        <Skeleton className="h-[1em] w-80 max-w-full" />
      </div>
      {/* The install command's box, at its resolved height. The string is
          URL-derived so the shell cannot draw it, but leaving the box out
          dropped the meta row and the whole list 76px on every navigation
          into this route. */}
      <InstallCommandBlockSkeleton className="mb-8" />
    </>
  );
}

// ── Well-known site: /site/[source] ───────────────────────────────────────

export function SiteHeaderView({ source }: { source: string }) {
  return (
    <>
      <Breadcrumb size="sm" className="mb-8">
        <BreadcrumbList>
          <HomeCrumb />
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{source}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <h1 className={cn(LISTING_TITLE_SCALE, "mb-6")}>{source}</h1>
    </>
  );
}

/** The site's install command, or the note saying why there is none. Needs
 *  the site's skills-index probe result (convex/wellKnown.ts). */
export function SiteInstallCommandView({
  source,
  wellKnown,
}: {
  source: string;
  wellKnown: WellKnownIndexes;
}) {
  const installCommand = buildSourceInstallCommand(source, wellKnown);
  return installCommand ? (
    <InstallCommandBlock command={installCommand} className="mb-8" />
  ) : (
    <InstallCommandUnavailable
      source={source}
      reason={uncoveredReason(source, wellKnown)}
      className="mb-8"
    />
  );
}

export function SiteHeaderSkeleton() {
  return (
    <>
      <Breadcrumb size="sm" className="mb-8">
        <BreadcrumbList>
          <HomeCrumb />
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <Skeleton className="h-4 w-28" />
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <div className={cn("mb-6", LISTING_TITLE_SCALE)}>
        <Skeleton className="h-[1em] w-64 max-w-full" />
      </div>
      {/* The install slot, at the 44px both branches take: a command, or the
          note explaining its absence. Below ~440px the note wraps to two lines
          and the list shifts 20px when it lands, the price of a sentence whose
          length depends on the domain name. */}
      <InstallCommandBlockSkeleton className="mb-8" />
    </>
  );
}

// ── A source's skills: shared by the repo and site pages ─────────────────

export function SourceListView({
  skills,
  totalInstalls,
  externalHref,
  externalIcon,
  externalLabel,
}: {
  skills: SourceSkills;
  totalInstalls: number;
  externalHref: string;
  externalIcon: IconSvgElement;
  externalLabel: string;
}) {
  return (
    <>
      <div className="mb-12 flex flex-wrap items-center gap-x-4 gap-y-3">
        <ListMeta>
          <span>
            {skills.length} skill{skills.length === 1 ? "" : "s"}
          </span>
          <span aria-hidden="true">·</span>
          <span>{formatInstalls(totalInstalls)} installs</span>
        </ListMeta>
        <ExternalButton href={externalHref} icon={externalIcon}>
          {externalLabel}
        </ExternalButton>
      </div>

      <CatalogSkillList skills={skills} />
    </>
  );
}

export function SourceListSkeleton({ rows }: { rows: number }) {
  return (
    <>
      <div className="mb-12 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex items-center gap-3 text-sm">
          <Skeleton className="h-4 w-20" />
          <span aria-hidden="true" className="text-muted-foreground">
            ·
          </span>
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="ml-auto">
          <Skeleton className="h-9 w-32 rounded-lg sm:h-8" />
        </div>
      </div>

      {/* The selection row CatalogSkillList renders above the column headers
          ("N skills from this source" + Add all / Remove all). Omitting it left
          ~44px unreserved, so the headers and every placeholder row below them
          jumped down the moment the list resolved. */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Skeleton className="h-4 w-48 max-w-[60%]" />
        <Skeleton className="h-9 w-32 rounded-lg sm:h-8" />
      </div>

      <div className="mb-2 flex items-center justify-between px-4 text-xs font-medium text-muted-foreground">
        <span>Skill</span>
        <span>Installs</span>
      </div>

      <SkeletonRows count={rows}>
        <Skeleton className="h-4 w-40" />
      </SkeletonRows>
    </>
  );
}

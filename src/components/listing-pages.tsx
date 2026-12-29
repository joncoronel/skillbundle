import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { GithubIcon } from "@hugeicons/core-free-icons";
import { AddAll } from "@/components/add-all";
import {
  CopyCommand,
  CopyCommandSkeleton,
  NoCommand,
} from "@/components/copy-command";
import { JsonLd } from "@/components/json-ld";
import {
  LinkGrid,
  LinkGridSkeleton,
  PageHeader,
  PageHeaderSkeleton,
  Trail,
} from "@/components/page";
import { SkillList } from "@/components/skill-list";
import { SkillRowsSkeleton, type SkillData } from "@/components/skill-row";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  buildSourceInstallCommand,
  uncoveredReason,
  type WellKnownIndexes,
} from "@/lib/install-commands";
import { ownerHref, sourceHref } from "@/lib/skill-urls";
import { breadcrumbLd } from "@/lib/structured-data";
import { formatInstalls, plural } from "@/lib/utils";

/**
 * An org's repos (`/[org]`), a repo's skills (`/[org]/[repo]`) and a site's skills
 * (`/site/[source]`). The routes load the data and show the skeletons, which have to
 * keep the pages' shape.
 */

function OutButton({
  href,
  icon,
  children,
}: {
  href: string;
  icon: IconSvgElement;
  children: string;
}) {
  return (
    <Button
      variant="secondary"
      nativeButton={false}
      render={<a href={href} target="_blank" rel="noopener noreferrer" />}
      leadingIcon={<HugeiconsIcon icon={icon} strokeWidth={2} />}
    >
      {children}
    </Button>
  );
}

const COMMAND_WIDTH = "mb-6 w-full max-w-2xl bg-card shadow-slab";

export function OrgView({
  org,
  repos,
  totalSkillCount,
  totalInstalls,
}: {
  org: string;
  repos: {
    source: string;
    repo: string;
    skillCount: number;
    totalInstalls: number;
  }[];
  totalSkillCount: number;
  totalInstalls: number;
}) {
  return (
    <>
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          { name: org, path: ownerHref(org) },
        ])}
      />
      <Trail current={org} />
      <PageHeader
        title={org}
        path={ownerHref(org)}
        actions={
          <OutButton href={`https://github.com/${org}`} icon={GithubIcon}>
            GitHub
          </OutButton>
        }
      >
        {plural(totalSkillCount, "skill")} in{" "}
        {plural(repos.length, "repository", "repositories")}, installed{" "}
        {formatInstalls(totalInstalls)} times
      </PageHeader>
      <LinkGrid
        columns={2}
        items={repos.map((r) => ({
          key: r.source,
          href: `/${r.source}`,
          label: r.repo,
          note: (
            <>
              {plural(r.skillCount, "skill")}
              <span className="ml-4 inline-block min-w-12 text-right font-semibold text-foreground">
                {formatInstalls(r.totalInstalls)}
                <span className="sr-only"> installs</span>
              </span>
            </>
          ),
        }))}
      />
    </>
  );
}

export function OrgSkeleton() {
  return (
    <>
      <Trail current={null} />
      <PageHeaderSkeleton />
      <LinkGridSkeleton count={8} columns={2} />
    </>
  );
}

/** A repo's or a site's skills. */
export function SourceView({
  source,
  skills,
  totalInstalls,
  wellKnown = {},
  outIcon,
}: {
  source: string;
  skills: SkillData[];
  totalInstalls: number;
  /** What a site's skills index lists. A GitHub repo doesn't need one. */
  wellKnown?: WellKnownIndexes;
  outIcon: IconSvgElement;
}) {
  const [org, repo] = source.split("/");
  const command = buildSourceInstallCommand(source, wellKnown);
  return (
    <>
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          ...(repo ? [{ name: org, path: ownerHref(org) }] : []),
          { name: repo ?? source, path: sourceHref(source) },
        ])}
      />
      <Trail crumbs={repo ? [[org, `/${org}`]] : []} current={repo ?? source} />
      <PageHeader
        title={repo ?? source}
        path={sourceHref(source)}
        actions={
          <>
            <OutButton
              href={`https://${repo ? `github.com/${source}` : source}`}
              icon={outIcon}
            >
              {repo ? "GitHub" : "Visit the site"}
            </OutButton>
            <AddAll skills={skills} />
          </>
        }
      >
        {plural(skills.length, "skill")}
        {repo ? ` by ${org}` : ""}, installed {formatInstalls(totalInstalls)}{" "}
        times
      </PageHeader>
      {command ? (
        <CopyCommand command={command} className={COMMAND_WIDTH} />
      ) : (
        <NoCommand
          source={source}
          reason={uncoveredReason(source, wellKnown)}
          className={COMMAND_WIDTH}
        />
      )}
      <SkillList skills={skills} hideSource />
    </>
  );
}

export function SourceSkeleton({
  isRepo,
  rows,
}: {
  isRepo: boolean;
  rows: number;
}) {
  return (
    <>
      <Trail crumbs={isRepo ? [null] : []} current={null} />
      <PageHeaderSkeleton />
      <CopyCommandSkeleton className={COMMAND_WIDTH} />
      <SkillRowsSkeleton rows={rows} />
    </>
  );
}

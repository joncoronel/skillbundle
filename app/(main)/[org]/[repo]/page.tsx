import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { representativeGitHubSkill } from "@/lib/representative-params";
import { loadSourceSkills } from "@/lib/source-skills";
import { GithubIcon } from "@hugeicons/core-free-icons";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import { NOT_FOUND_ROBOTS } from "@/lib/soft-404";
import { truncateWords } from "@/lib/seo";
import { sourceHref } from "@/lib/skill-urls";
import {
  RepoHeaderSkeleton,
  RepoHeaderView,
  SourceListSkeleton,
  SourceListView,
} from "@/components/listing-pages";

type Params = Promise<{ org: string; repo: string }>;

// One representative repo is prerendered so Next can extract this route's App
// Shell; every other repo is served that shell instantly and upgraded in the
// background on its first visit (the default dynamicParams behaviour under
// Cache Components).
export async function generateStaticParams() {
  const { source } = await representativeGitHubSkill();
  const [org, repo] = source.split("/");
  return [{ org, repo }];
}

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { org, repo } = await params;
  const source = `${org}/${repo}`;
  // Guarded for the same reason as the org route: `generateMetadata` runs
  // outside every boundary and awaits the same `'use cache'` loader the body
  // does, so an unguarded throw takes the route down before DataErrorBoundary
  // can render its fallback. A transient failure falls into the not-found
  // branch, the safe direction for metadata.
  const { skills } = (await loadSourceSkills(source).catch(() => null)) ?? {
    skills: [],
  };

  if (skills.length === 0) {
    return {
      title: "Repository not found | SkillBundle",
      robots: NOT_FOUND_ROBOTS,
    };
  }

  // "Agent skills in <source>", not "<source> — skills": the old form read as
  // "anthropics/skills — skills" on the repos actually named `skills`, which is
  // most of the big ones. Leading with the category term also puts the words
  // people search at the front, where a truncated title keeps them.
  const title = `Agent skills in ${source} | SkillBundle`;
  const description = truncateWords(
    `${skills.length} agent skill${skills.length === 1 ? "" : "s"} published by ${source}, for Claude Code, Cursor and Codex. Install counts and change history for each.`,
    160,
  );

  // No `images`: see the org route.
  return {
    title,
    description,
    alternates: { canonical: sourceHref(source) },
    openGraph: { title, description, type: "website", url: sourceHref(source) },
  };
}

// `params` is passed into the boundaries rather than awaited here. See the
// matching comment in app/(main)/[org]/page.tsx — awaiting above the Suspense
// empties this route's shared App Shell and makes every client navigation into
// it blocking, while direct page loads still look fine.
export default function RepoPage({ params }: { params: Params }) {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-12 pb-24">
      <Suspense fallback={<RepoHeaderSkeleton />}>
        <RepoHeader params={params} />
      </Suspense>

      <DataErrorBoundary label="this repository's skills">
        <Suspense fallback={<RepoListSkeleton />}>
          <RepoListContent params={params} />
        </Suspense>
      </DataErrorBoundary>
    </div>
  );
}

async function RepoHeader({ params }: { params: Params }) {
  const { org, repo } = await params;
  return <RepoHeaderView org={org} repo={repo} />;
}

async function RepoListContent({ params }: { params: Params }) {
  const { org, repo } = await params;
  const source = `${org}/${repo}`;
  const { skills, totalInstalls } = await loadSourceSkills(source);

  if (skills.length === 0) {
    notFound();
  }

  return (
    <SourceListView
      skills={skills}
      totalInstalls={totalInstalls}
      externalHref={`https://github.com/${source}`}
      externalIcon={GithubIcon}
      externalLabel="View on GitHub"
    />
  );
}

function RepoListSkeleton() {
  return <SourceListSkeleton rows={6} />;
}

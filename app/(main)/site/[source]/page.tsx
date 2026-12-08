import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { representativeWellKnownSkill } from "@/lib/representative-params";
import { loadSourceSkills } from "@/lib/source-skills";
import { GlobalSearchIcon } from "@hugeicons/core-free-icons";
import { InstallCommandBlockSkeleton } from "@/components/install-command-block";
import { loadWellKnownIndexes } from "@/lib/well-known-index";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import { NOT_FOUND_ROBOTS } from "@/lib/soft-404";
import { truncateWords } from "@/lib/seo";
import { sourceHref } from "@/lib/skill-urls";
import {
  SiteHeaderSkeleton,
  SiteHeaderView,
  SiteInstallCommandView,
  SourceListSkeleton,
  SourceListView,
} from "@/components/listing-pages";

type Params = Promise<{ source: string }>;

// One representative source is prerendered so Next can extract this route's App
// Shell; every other source is served that shell instantly and upgraded in the
// background on its first visit (the default dynamicParams behaviour under
// Cache Components).
export async function generateStaticParams() {
  const { source } = await representativeWellKnownSkill();
  return [{ source }];
}

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { source } = await params;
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
      title: "Source not found | SkillBundle",
      robots: NOT_FOUND_ROBOTS,
    };
  }

  // Same shape as the GitHub repo route's title; see the note there. This one
  // is the site's best-performing page type today — `/site/arkdocs.tos-cn-
  // beijing.volces.com` was the top page by clicks in Search Console over
  // 9-17 Sep 2026 — so it is worth keeping the two consistent rather than
  // letting the well-known namespace drift into its own wording.
  const title = `Agent skills from ${source} | SkillBundle`;
  const description = truncateWords(
    `${skills.length} agent skill${skills.length === 1 ? "" : "s"} published at ${source}, for Claude Code, Cursor and Codex. Install counts and change history for each.`,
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
export default function WellKnownSourcePage({ params }: { params: Params }) {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-12 pb-24">
      <Suspense fallback={<SiteHeaderSkeleton />}>
        <SourceHeader params={params} />
      </Suspense>

      <DataErrorBoundary label="this source's skills">
        <Suspense fallback={<SiteListSkeleton />}>
          <SourceListContent params={params} />
        </Suspense>
      </DataErrorBoundary>
    </div>
  );
}

async function SourceHeader({ params }: { params: Params }) {
  const { source } = await params;

  return (
    <>
      <SiteHeaderView source={source} />
      {/* Its own boundary, because it is the only part of this header that
          needs Convex. The repo page builds its command from the URL alone and
          says so; putting this read above the title would have made the
          breadcrumb and the title wait on it too. */}
      <Suspense fallback={<InstallCommandBlockSkeleton className="mb-8" />}>
        <SourceInstallCommand source={source} />
      </Suspense>
    </>
  );
}

async function SourceInstallCommand({ source }: { source: string }) {
  const wellKnown = await loadWellKnownIndexes(source);
  return <SiteInstallCommandView source={source} wellKnown={wellKnown} />;
}

async function SourceListContent({ params }: { params: Params }) {
  const { source } = await params;
  const { skills, totalInstalls } = await loadSourceSkills(source);

  if (skills.length === 0) {
    notFound();
  }

  return (
    <SourceListView
      skills={skills}
      totalInstalls={totalInstalls}
      externalHref={`https://${source}`}
      externalIcon={GlobalSearchIcon}
      externalLabel={`Visit ${source}`}
    />
  );
}

function SiteListSkeleton() {
  return <SourceListSkeleton rows={4} />;
}

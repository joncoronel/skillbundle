import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { fetchQuery } from "convex/nextjs";
import { representativeGitHubSkill } from "@/lib/representative-params";
import { api } from "@/convex/_generated/api";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import { SKILL_SYNC_TAG } from "@/lib/cache-tags";
import { NOT_FOUND_ROBOTS } from "@/lib/soft-404";
import { truncateWords } from "@/lib/seo";
import {
  OrgHeaderSkeleton,
  OrgHeaderView,
  OrgListSkeleton,
  OrgListView,
} from "@/components/listing-pages";

type Params = Promise<{ org: string }>;

// One representative org is prerendered so Next can extract this route's App
// Shell; every other org is served that shell instantly and upgraded in the
// background on its first visit (the default dynamicParams behaviour under
// Cache Components).
export async function generateStaticParams() {
  const { source } = await representativeGitHubSkill();
  return [{ org: source.split("/")[0] }];
}

// `'use cache'` isolates `fetchQuery`'s no-store fetch behind a cache boundary
// and keys the result by `org`, so the route prerenders and the
// `generateMetadata` pass + page body share one entry. Tagged "skill-sync" so it
// busts in lockstep with the skill pages whenever the catalog changes — the
// daily syncSkills ping and addSkillManually both hit this tag. Without it a
// newly-added org would 404 here for up to a day even though its skill pages
// already render (e.g. a manual add of the first skill in a new org).
async function loadOrg(org: string) {
  "use cache";
  cacheLife("days");
  cacheTag(SKILL_SYNC_TAG);
  return fetchQuery(api.skills.listRepoAggregatesByOrg, { org });
}

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { org } = await params;
  // Guarded so a Convex outage degrades to the region fallback instead of
  // taking the whole route down. `generateMetadata` runs outside every
  // boundary, and it awaits the same `'use cache'` loader the body does — so an
  // unguarded throw here rejects before `DataErrorBoundary` can render, making
  // the graceful degradation it was added for unreachable on this route.
  // Same conflation as the bundle route: a transient failure falls into the
  // not-found branch, which is the safe direction for metadata.
  const org_ = await loadOrg(org).catch(() => null);
  const { repos, totalSkillCount } = org_ ?? { repos: [], totalSkillCount: 0 };

  if (repos.length === 0) {
    return {
      title: "Organization not found | SkillBundle",
      robots: NOT_FOUND_ROBOTS,
    };
  }

  // The repo count was the whole title before, which spent the most valuable
  // characters on the least searched fact. The publisher name and the category
  // term are what a query contains; the count moves to the description, where
  // it does its real job of making the result look worth opening.
  const title = `${org} agent skills | SkillBundle`;
  // Through the same 160-char budget the skill pages use. An org slug can run
  // long, so this is not always slack: see the well-known route, which measured
  // 164 before this.
  const description = truncateWords(
    `${totalSkillCount} agent skill${totalSkillCount === 1 ? "" : "s"} from ${org}, across ${repos.length} repositor${repos.length === 1 ? "y" : "ies"}. Install counts, change history and security audits for each.`,
    160,
  );

  // No `images`: this segment's own opengraph-image.tsx attaches only when the
  // openGraph set here leaves the key out.
  return {
    title,
    description,
    alternates: { canonical: `/${org}` },
    openGraph: { title, description, type: "website", url: `/${org}` },
  };
}

// The `params` promise is passed into the Suspense boundaries rather than
// awaited here, and that is load-bearing: under Partial Prefetching, Next
// builds ONE App Shell per route and reuses it for every link to that route, so
// the shell is rendered without URL data. Awaiting `params` at the top of the
// page would put every element below it — including the list skeleton — behind
// that unknown value, leaving the shared shell empty and making every client
// navigation into this route blocking.
//
// Direct page loads look fine either way (the URL is known), which is exactly
// why this regressed silently. The e2e guard in e2e/instant-navigation.spec.ts
// asserts the client-navigation case specifically.
export default function OrgPage({ params }: { params: Params }) {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-12 pb-24">
      <Suspense fallback={<OrgHeaderSkeleton />}>
        <OrgHeader params={params} />
      </Suspense>

      <DataErrorBoundary label="this organization's repositories">
        <Suspense fallback={<OrgListSkeleton />}>
          <OrgListContent params={params} />
        </Suspense>
      </DataErrorBoundary>
    </div>
  );
}

// Breadcrumb tail and title are the org name itself — URL data, so they can
// never be part of the shared shell. They get their own boundary so the list
// below isn't held back waiting on them.
async function OrgHeader({ params }: { params: Params }) {
  const { org } = await params;
  return <OrgHeaderView org={org} />;
}

async function OrgListContent({ params }: { params: Params }) {
  const { org } = await params;
  const { repos, totalSkillCount, totalInstalls } = await loadOrg(org);

  if (repos.length === 0) {
    notFound();
  }

  return (
    <OrgListView
      org={org}
      repos={repos}
      totalSkillCount={totalSkillCount}
      totalInstalls={totalInstalls}
    />
  );
}

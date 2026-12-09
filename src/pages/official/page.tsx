import type { Metadata } from "next";
import { Suspense } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { fetchQuery } from "convex/nextjs";
import { api } from "@/convex/_generated/api";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import { SKILL_SYNC_TAG } from "@/lib/cache-tags";
import {
  OfficialHeader,
  OfficialOwnersView,
  OfficialPageSkeleton,
} from "@/components/catalog-pages";

export const metadata: Metadata = {
  title: "Official skills | SkillBundle",
  description:
    "First-party skills curated by the makers: companies and orgs publishing skills for the technology they build.",
  alternates: { canonical: "/official" },
  openGraph: { type: "website", url: "/official" },
};

// Tagged "skill-sync" so the curated list busts in lockstep with the catalog
// instead of drifting up to a day behind it. Both writers of this data already
// ping that tag via /api/revalidate — convex/curatedRefresh.ts (weekly curated
// refresh) and convex/skills.ts (daily sync) — so this needs no new tag and no
// change to the allowlist in app/api/revalidate/route.ts. Without it, a newly
// curated publisher stays invisible here even though its skill pages already
// render. The cacheLife window is the fallback for a missed ping.
async function loadCuratedOwners() {
  "use cache";
  cacheLife("days");
  cacheTag(SKILL_SYNC_TAG);
  return fetchQuery(api.curated.listCuratedOwners, {});
}

export default async function OfficialPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-12 pb-20">
      <OfficialHeader />

      <div className="mt-12">
        <DataErrorBoundary label="the curated publishers">
          <Suspense fallback={<OfficialPageSkeleton />}>
            <OfficialContent />
          </Suspense>
        </DataErrorBoundary>
      </div>
    </div>
  );
}

async function OfficialContent() {
  const owners = await loadCuratedOwners();
  return <OfficialOwnersView owners={owners} />;
}

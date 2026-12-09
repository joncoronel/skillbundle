import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { SkillExplorer } from "@/components/skill-explorer";
import { JsonLd } from "@/components/json-ld";
import { siteLd } from "@/lib/structured-data";
import { HOME_POPULAR_TAG } from "@/lib/cache-tags";
import { metadata } from "~/pages/home/page";
import { homePopularQuery } from "~/lib/catalog-queries";
import { headFromMetadata } from "~/lib/next-metadata";
import { listingCacheHeaders } from "~/server/cache-headers";

/**
 * The home page (src/pages/home/page.tsx on Next): the skill explorer, opened on
 * the 30 most popular skills. Search, filters and further pages load in the
 * browser (Typesense and Convex), as on Next. Cached a day under
 * `home-popular`, which Convex pings after the daily sync.
 */
export const Route = createFileRoute("/_main/")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(homePopularQuery()),
  headers: () => listingCacheHeaders(HOME_POPULAR_TAG),
  head: () => headFromMetadata(metadata),
  component: Home,
});

function Home() {
  const { data } = useSuspenseQuery(homePopularQuery());
  return (
    <div className="mx-auto max-w-6xl px-4">
      {/* Site-level structured data, as on Next: the SearchAction here is
          what can earn a sitelinks search box under a branded result. */}
      <JsonLd data={siteLd()} />
      <SkillExplorer initialPopularSkills={data} />
    </div>
  );
}

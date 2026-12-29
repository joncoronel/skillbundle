import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { HomePage } from "@/components/home-page";
import { JsonLd } from "@/components/json-ld";
import { siteLd } from "@/lib/structured-data";
import { HOME_POPULAR_TAG } from "@/lib/cache-tags";
import { metadata } from "@/pages/home/metadata";
import { homePopularQuery } from "@/lib/catalog-queries";
import { pageHead } from "@/lib/page-head";
import { listingCacheHeaders } from "@/server/cache-headers";

/**
 * The home page: the skill explorer, opened on the 30 most popular skills.
 * Search, filters and further pages load in the browser (Typesense and
 * our own server). Cached a day under
 * `home-popular`, which the daily sync clears.
 */
export const Route = createFileRoute("/_main/")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(homePopularQuery()),
  headers: () => listingCacheHeaders(HOME_POPULAR_TAG),
  head: () => pageHead(metadata),
  component: Home,
});

function Home() {
  const { data } = useSuspenseQuery(homePopularQuery());
  return (
    <>
      {/* What can earn a search box under our own result in Google. */}
      <JsonLd data={siteLd()} />
      <HomePage popular={data} />
    </>
  );
}

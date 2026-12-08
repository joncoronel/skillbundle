import { useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useConvexAuth, useQuery, type Preloaded } from "convex/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { convexToJson } from "convex/values";
import { api } from "@/convex/_generated/api";
import { BundleView } from "@/app/(main)/bundle/[id]/bundle-view";
import { BundleShell } from "@/app/(main)/bundle/[id]/loading";
import { SITE_URL } from "@/lib/site-url";
import { getBundlePage } from "~/server/bundle-page";
import { ogImageMeta } from "~/lib/og-meta";
import { uncachedPageHeaders } from "~/server/cache-headers";

/**
 * A bundle (app/(main)/bundle/[id]/page.tsx on Next).
 *
 * The server reads without the visitor's sign-in (src/server/bundle-page.ts),
 * so it sees public bundles only. Bundles are private by default, so "the
 * server found nothing" usually means "ask again signed in", not "not found":
 * in that case this waits for Clerk and runs the query in the browser, where
 * Convex has the token, and shows the bundle skeleton meanwhile. Without that
 * wait, an owner opening their own private bundle would see "Bundle not
 * found" until the signed-in result arrived.
 */

const bundlePageQuery = (urlId: string) =>
  queryOptions({
    queryKey: ["bundle-page", urlId],
    queryFn: () => getBundlePage({ data: urlId }),
    staleTime: 60_000,
  });

export const Route = createFileRoute("/_main/bundle/$id")({
  loader: async ({ context, params }) => {
    const data = await context.queryClient.ensureQueryData(
      bundlePageQuery(params.id),
    );
    return data.meta;
  },
  // Never cached: see uncachedPageHeaders.
  headers: () => uncachedPageHeaders(),
  // Matches generateMetadata on Next. A private or missing bundle (all the
  // server can see) is "Bundle", not indexed. The OG image route isn't
  // ported yet (group D), so the image URL 404s until it is.
  head: ({ params, loaderData: meta }) => {
    if (!meta) {
      return {
        meta: [
          { title: "Bundle" },
          { name: "robots", content: "noindex, follow" },
        ],
      };
    }
    const description =
      meta.description ||
      `A bundle of ${meta.skills} AI coding assistant skill${meta.skills === 1 ? "" : "s"}, curated by ${meta.creatorName}.`;
    const url = `${SITE_URL}/bundle/${params.id}`;
    return {
      meta: [
        { title: `${meta.name} | SkillBundle` },
        { name: "description", content: description },
        { property: "og:title", content: meta.name },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: url },
        // Next's openGraph.images: the versioned card, alt = the name.
        ...ogImageMeta(`/bundle/${params.id}/og/${meta.version}`, meta.name),
        ...(meta.isPublic ? [] : [{ name: "robots", content: "noindex" }]),
      ],
      links: [{ rel: "canonical", href: url }],
    };
  },
  pendingComponent: () => <BundleShell />,
  component: BundlePage,
});

function BundlePage() {
  const { id } = Route.useParams();
  const { data } = useSuspenseQuery(bundlePageQuery(id));
  if (data.meta) {
    return (
      <BundleView
        preloadedBundle={data.preloadedBundle}
        preloadedChanges={data.preloadedChanges}
        urlId={id}
      />
    );
  }
  return <SignedInBundle urlId={id} />;
}

/** The server couldn't see this bundle: ask Convex again from the browser,
 *  once Clerk has settled, before deciding it doesn't exist. */
function SignedInBundle({ urlId }: { urlId: string }) {
  const { isLoading } = useConvexAuth();
  const args = { urlId };
  // Skipped until auth has settled, so the first answer is the signed-in one.
  const bundle = useQuery(api.bundles.getByUrlId, isLoading ? "skip" : args);
  const changes = useQuery(
    api.skillVersions.listChangesForBundle,
    isLoading ? "skip" : args,
  );
  useBundleTitle(bundle?.name);
  if (isLoading || bundle === undefined || changes === undefined) {
    return <BundleShell owner />;
  }
  return (
    <BundleView
      preloadedBundle={preloaded(api.bundles.getByUrlId, args, bundle)}
      preloadedChanges={preloaded(
        api.skillVersions.listChangesForBundle,
        args,
        changes,
      )}
      urlId={urlId}
    />
  );
}

/** The tab title Next gave a bundle its owner can see. `head()` only knows
 *  what the server saw, which is "Bundle" for a private one (it reads
 *  without the visitor's sign-in); this sets the name once the browser has
 *  it, and puts the old title back on leaving, because the router only
 *  rewrites <title> when its own value changes. */
function useBundleTitle(name: string | undefined) {
  useEffect(() => {
    if (!name) return;
    const before = document.title;
    document.title = `${name} | SkillBundle`;
    return () => {
      document.title = before;
    };
  }, [name]);
}

/** Packs a result the browser already has into usePreloadedQuery's shape. */
function preloaded<Q extends FunctionReference<"query">>(
  query: Q,
  args: Q["_args"],
  value: Q["_returnType"],
): Preloaded<Q> {
  return {
    _name: getFunctionName(query),
    _argsJSON: convexToJson(args),
    _valueJSON: convexToJson(value as never),
  } as Preloaded<Q>;
}

import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { GlobalBundleBar } from "@/components/global-bundle-bar";
import { LocalBundleImporter } from "@/components/local-bundle-importer";
import { SiteFooter } from "@/components/site-footer";

export default function MainLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen">
      {/* First focusable thing in the DOM, so Tab-once reaches it. Without it a
          keyboard user crosses 8 header stops — brand, four nav links, theme,
          and both auth actions — before any page content, on every navigation.

          `z-50` because the header's layering contract tops out at z-40 for the
          pill (see app-header.tsx); this has to clear it while visible. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-surface-3 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-[var(--surface-shadow-3),var(--surface-rim-3)] focus:outline-2 focus:outline-offset-2 focus:outline-ring/60"
      >
        Skip to content
      </a>

      <AppHeader />

      {/* THE landmark for every route in this group, and the skip link's target.
          Pages render their own width/padding wrapper inside it and must NOT
          render a `<main>` of their own — nesting two is invalid and both would
          be visible, unlike the hidden one React parks during streaming.

          It lives here because per-page landmarks failed silently: `/[org]`,
          `/[org]/[repo]` and `/site/[source]` shipped with no `<main>` at all
          and nothing caught it. A layout cannot be missed, including by routes
          added later. `e2e/landmarks.spec.ts` asserts exactly one.

          `tabIndex={-1}` lets it accept programmatic focus; without it the
          browser scrolls but focus stays in the header, so the next Tab returns
          there and the skip link achieves nothing. Its own focus ring is
          suppressed because a ring around the whole page reads as a rendering
          fault — the first Tab after the jump shows a real one.

          `scroll-mt-24` is the same 96px every anchor target in this app takes
          (DESIGN.md §4), and it is not cosmetic here. Without it the fragment
          jump aligns this element to y=0, the sticky header re-pins over that
          band, and measured: the page scrolled 72px and put the first content
          at y=48 behind a header whose bottom is 72 — the link left you worse
          off than not using it. At 96px the target clamps to 0, so activating
          it scrolls nothing and only moves focus, which is what it should
          do.

          The min-height keeps the footer below the fold on short pages (an
          empty dashboard, a loading skeleton): the header's height (68px, 72px
          from `sm`, see app-header.tsx) plus the footer's 96px `mt-24`, so at
          scroll-top the footer's top border sits exactly at the bottom of the
          viewport. Change either and this has to follow. `svh` rather than
          `dvh` because the small viewport is the one showing at scroll-top on
          mobile, and it doesn't change as the URL bar collapses, so nothing
          relayouts mid-scroll. */}
      <main
        id="main-content"
        tabIndex={-1}
        className="min-h-[calc(100svh-10.25rem)] scroll-mt-24 focus:outline-none sm:min-h-[calc(100svh-10.5rem)]"
      >
        {children}
      </main>

      {/* Outside <main> on purpose: `contentinfo` is its own landmark, and
          nesting it inside the main landmark takes that away.
          `e2e/landmarks.spec.ts` asserts exactly one <main>, which this must
          not become part of. No <Suspense> needed: it is fully static, so it
          is in every page's server-rendered HTML, which is also what makes the
          legal links crawlable. */}
      <SiteFooter />

      {/* Lives in the layout (not per page) so the same instance — and its
          open/collapsed state — persists across home ↔ compare navigations.
          GlobalBundleBar reads the pathname to gate visibility. It sits behind
          <Suspense> because that read suspended on Next; useLocation does not,
          so the fallback never shows. The bar self-hides on an empty
          selection, so the null fallback is correct either way. */}
      <Suspense fallback={null}>
        <GlobalBundleBar />
      </Suspense>

      {/* Moves bundles saved in the browser into the account on sign-in.
          Renders nothing and reads no URL state, so it needs no boundary. */}
      <LocalBundleImporter />
    </div>
  );
}

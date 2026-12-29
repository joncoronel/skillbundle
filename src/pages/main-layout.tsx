import type { ReactNode } from "react";
import { AppHeader } from "@/components/app-header";
import { ExplorerStateProvider } from "@/components/explorer-state";
import { GlobalSelectionBar } from "@/components/global-selection-bar";
import { SiteFooter } from "@/components/site-footer";

export default function MainLayout({ children }: { children: ReactNode }) {
  return (
    // Around everything, because the header's search box and the home page's results
    // read the same search.
    <ExplorerStateProvider>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-xl focus:bg-primary focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to content
      </a>

      <AppHeader />

      {/* The one <main>, for every page: a page must not render its own
          (e2e/landmarks.spec.ts). `tabIndex` lets the skip link move focus here. The
          height keeps the footer below the fold on a short page. */}
      <main
        id="main-content"
        tabIndex={-1}
        className="min-h-[calc(100svh-4rem)] scroll-mt-24 focus:outline-none sm:min-h-[calc(100svh-4.75rem)]"
      >
        {children}
      </main>

      <SiteFooter />

      {/* In the layout, so it stays open from page to page. */}
      <GlobalSelectionBar />
    </ExplorerStateProvider>
  );
}

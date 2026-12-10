import type { PageMeta } from "@/lib/page-head";
import { CompareContent } from "./compare-content";

// The page is the same for everyone: the compared skills live in the `skills`
// search param, read client-side via nuqs, and each column fetches its skill
// from Convex on the client. Comparison combos are high-cardinality and rarely
// revisited, so a cached page per combo would not pay off; adding/removing
// columns is a shallow URL update with no navigation. See "Compare stays a
// query parameter" in docs/architecture.md.

// The OG image is the generic compare card (src/routes/(og)/, set in the
// route's head()), which every `?skills=` variant shares. A per-combo card
// would mean a page per combo, which this high-cardinality, rarely-revisited
// page deliberately avoids.
export const metadata: PageMeta = {
  title: "Compare Skills",
  description: "Compare AI coding assistant skills side by side.",
  path: "/compare",
};

export default function ComparePage() {
  return (
    <div className="mx-auto max-w-7xl px-4 pt-12 pb-24">
      <header>
        <h1 className="text-display">Compare.</h1>
        <p className="mt-3 max-w-prose text-sm text-muted-foreground">
          Installs, rank, audits, and docs side by side, with every skill&apos;s
          install trend on one chart. Pick up to three and see which earns the
          spot in your bundle.
        </p>
      </header>
      <div className="mt-10">
        <CompareContent />
      </div>
      {/* The floating bundle selection bar is mounted by the main layout
          (GlobalBundleBar), so the instance carried over from the discovery
          surfaces persists here. */}
    </div>
  );
}

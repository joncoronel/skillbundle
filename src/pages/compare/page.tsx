import { PageFrame, Trail } from "@/components/page";
import type { PageMeta } from "@/lib/page-head";
import { CompareContent } from "./compare-content";

// One cached page for every comparison: which skills are in it is in the address, and
// the browser loads them (docs/architecture.md, "Compare stays a query parameter").
// The share image is the same for all of them for the same reason.
export const metadata: PageMeta = {
  title: "Compare Skills",
  description: "Compare AI coding assistant skills side by side.",
  path: "/compare",
};

export default function ComparePage() {
  return (
    <PageFrame>
      <Trail current="Compare" />
      <CompareContent />
    </PageFrame>
  );
}

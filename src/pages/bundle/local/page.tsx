import type { PageMeta } from "~/lib/page-head";
import { LocalBundleView } from "./local-bundle-view";

// A bundle saved in this browser. The same page for everyone, with the id in
// `?id=` like `/compare`.
export const metadata: PageMeta = {
  title: "Saved bundle",
  noindex: true,
};

export default function LocalBundlePage() {
  return <LocalBundleView />;
}

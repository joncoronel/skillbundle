import type { Metadata } from "~/lib/page-metadata";
import { LocalBundleView } from "./local-bundle-view";

// A bundle saved in this browser. The same page for everyone, with the id in
// `?id=` like `/compare`.
export const metadata: Metadata = {
  title: "Saved bundle",
  robots: { index: false, follow: false },
};

export default function LocalBundlePage() {
  return <LocalBundleView />;
}

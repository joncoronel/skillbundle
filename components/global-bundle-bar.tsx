"use client";

import { useLocation } from "@tanstack/react-router";
import { BundleBar } from "@/components/bundle-bar";

// The bar belongs on every browse/discovery surface — anywhere a user can find
// and add skills. Those include the dynamic source/skill routes (`/:org`,
// `/:org/:repo`, `/:org/:repo/:skill`, `/site/*`), which no exact-match list can
// enumerate. So the rule is inverted: show everywhere EXCEPT a small set of
// reserved non-browse first segments. Only (main)-group routes ever reach this
// component (it's mounted from that layout), so the reserved set just needs the
// non-browse routes inside (main); `/compare`, `/official`, and all
// org/repo/skill/site paths fall through to "browse". The bar self-hides when
// the selection is empty, so an over-broad match is cosmetic only.
const RESERVED_FIRST_SEGMENTS = new Set([
  "dashboard",
  "bundle",
  "settings",
  "pricing",
  "dev",
  "test",
  "privacy",
  "terms",
]);

function isBrowseRoute(pathname: string): boolean {
  const firstSegment = pathname.split("/")[1] ?? "";
  if (firstSegment === "") return true; // home ("/")
  return !RESERVED_FIRST_SEGMENTS.has(firstSegment);
}

/**
 * Mounts the bundle bar from the (main) layout so the same instance persists
 * across navigations between bundle surfaces — the expanded tray and other
 * local state survive e.g. home → repo → skill instead of remounting per page.
 * Navigating to a reserved (non-browse) route unmounts it (state resets).
 */
export function GlobalBundleBar() {
  const pathname = useLocation({ select: (l) => l.pathname });
  if (!isBrowseRoute(pathname)) return null;
  return <BundleBar />;
}

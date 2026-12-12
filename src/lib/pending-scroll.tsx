import { useLayoutEffect, type ComponentType } from "react";
import { useRouterState } from "@tanstack/react-router";

/**
 * Wraps a route's `pendingComponent` so the skeleton starts at the top of the
 * page.
 *
 * TanStack Router resets scroll on `onRendered`, which fires once the new
 * route's real component has rendered, not when its skeleton shows. Without
 * this, a link tapped far down a long list opened the skeleton at the old
 * scroll position, mostly above the viewport, and the jump to the top came
 * only with the content. Next.js scrolled when `loading.tsx` committed, which
 * is what this restores.
 *
 * Only when the path changes and there is no hash: a search-only change
 * (filters) stays put, and a hash link scrolls to its target. On Back, the
 * router's scroll restoration still applies its saved position when the page
 * renders; the skeleton just starts at the top instead of wherever the
 * previous page was. The router saves the old page's position before a
 * skeleton can mount (on `onBeforeLoad`), so this does not overwrite it.
 *
 * Reads only `useRouterState`: `location` is where the navigation is going,
 * `resolvedLocation` the page still committed.
 */
export function withPendingScrollReset(Pending: ComponentType) {
  return function PendingWithScrollReset() {
    const to = useRouterState({ select: (s) => s.location });
    const from = useRouterState({ select: (s) => s.resolvedLocation });
    useLayoutEffect(() => {
      if (!from || to.hash || to.pathname === from.pathname) return;
      window.scrollTo(0, 0);
      // Once per skeleton: it mounts for one navigation.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return <Pending />;
  };
}

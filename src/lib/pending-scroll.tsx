import { useLayoutEffect, type ComponentType } from "react";
import { useRouter } from "@tanstack/react-router";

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
 * Per route rather than once in a layout: a layout can only watch for a
 * pending navigation, which also starts on cached navigations that never show
 * a skeleton, and scrolling there would jump the OLD page to the top for a
 * frame. This runs exactly when a skeleton commits.
 *
 * Only when the path changes, there is no hash, and the navigation moves
 * forward in history. A search-only change (filters) stays put, a hash link
 * scrolls to its target, and Back is left to the router's scroll restoration,
 * which applies the saved position on render (scrolling up first would make
 * that two jumps). The router saves the old page's position on `onBeforeLoad`,
 * before a skeleton can mount. One case it can't cover: a second tap while a
 * skeleton is still showing saves the old page again, now at the top.
 *
 * Reads the router's state once, in the effect, rather than subscribing:
 * `location` is where the navigation is going, `resolvedLocation` the page
 * still committed, and each entry's `__TSR_index` (typed on the location's
 * state) is its position in history.
 */
export function withPendingScrollReset(Pending: ComponentType) {
  return function PendingWithScrollReset() {
    const router = useRouter();
    useLayoutEffect(() => {
      const { location: to, resolvedLocation: from } = router.state;
      if (!from || to.hash || to.pathname === from.pathname) return;
      if (to.state.__TSR_index < from.state.__TSR_index) return;
      window.scrollTo(0, 0);
    }, [router]);
    return <Pending />;
  };
}

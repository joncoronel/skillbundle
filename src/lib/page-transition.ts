import type { AnyRouter, ParsedLocation } from "@tanstack/react-router";
import { canAnimateScene, runScene } from "@/lib/scene";

/**
 * Moving between pages. The old page fades, the new one comes in, and the name that was
 * clicked travels to become the new page's title (or back into its row). The header and
 * the selection bar hold still.
 *
 * A name that can travel is marked `data-title={path of its page}`, on links to the page
 * and on the page's own title. No match on screen, or more than one, and the pages only
 * fade.
 *
 * The router swaps pages at two points: the skeleton, when the data isn't here yet, and
 * the page itself. Its `defaultViewTransition` only covers the second, by which time the
 * clicked name is long gone. So this handles both: the first one moves, and the page then
 * takes the skeleton's place without a second animation.
 */

/** When the title now travelling has landed. */
let landing: Promise<void> | undefined;

let arriving: { path: string; title: string } | undefined;

/** The clicked name, for the skeleton of the page it leads to. */
export const arrivingTitle = (path: string) =>
  arriving?.path === path ? arriving.title : undefined;

const isOnScreen = (el: Element) => {
  const { top, bottom, width } = el.getBoundingClientRect();
  return width > 0 && bottom > 0 && top < innerHeight;
};

function findTitle(path: string) {
  const found = [
    ...document.querySelectorAll<HTMLElement>(
      `[data-title="${CSS.escape(path)}"]`,
    ),
  ].filter(isOnScreen);
  return found.length === 1 ? found[0] : undefined;
}

/** Off-screen rows are skipped by the browser (`content-visibility` in skill-row.tsx), and
 *  new ones count as off screen until they're first drawn. That is too late for this. */
const name = (el: HTMLElement) => {
  const row = el.closest<HTMLElement>("li");
  el.style.viewTransitionName = "title";
  row?.style.setProperty("content-visibility", "visible");
  return () => {
    el.style.viewTransitionName = "";
    row?.style.removeProperty("content-visibility");
  };
};

/** The big search box, when it's in view (src/components/search-box.tsx). */
const heroBox = () => {
  const go = document.querySelector("main [data-scene=go]");
  return go !== null && isOnScreen(go);
};

const isBareHome = (l: ParsedLocation) =>
  l.pathname === "/" && Object.keys(l.search).length === 0;

export function setUpPageTransitions(router: AnyRouter) {
  // Swiping back on a phone already shows the old page sliding in.
  let browserAnimated = false;
  addEventListener(
    "popstate",
    (e) => {
      browserAnimated = e.hasUAVisualTransition;
    },
    { capture: true },
  );

  /** Swaps the page with `swap`, animated if it's a move to another page. */
  function move<T>(swap: () => Promise<T>): Promise<T> {
    const to: ParsedLocation = router.latestLocation;
    const from = router.state.resolvedLocation;
    const skip = browserAnimated;
    browserAnimated = false;
    if (!from || from.pathname === to.pathname) return swap();

    const isBack = to.state.__TSR_index < from.state.__TSR_index;
    // Forward follows the link. Back returns the title to where it came from.
    const paths = [to.pathname, from.pathname];
    if (isBack) paths.reverse();
    const path = paths.find(findTitle);
    const old = path === undefined ? undefined : findTitle(path);
    arriving =
      old && path === to.pathname
        ? { path, title: old.textContent }
        : undefined;
    if (skip || !canAnimateScene()) return swap();

    const undo = old ? [name(old)] : [];
    let isOver = false;
    const boxMoves = heroBox() || (isBareHome(to) && !isBack);
    return new Promise((resolve, reject) => {
      const over = runScene(
        async () => {
          try {
            resolve(await swap());
          } catch (error) {
            reject(error as Error);
          }
          // Cut short meanwhile, and nothing would take a new name off again.
          if (isOver) return;
          const now = path === undefined ? undefined : findTitle(path);
          if (now && now !== old) undo.push(name(now));
        },
        {
          pageChange: isBack ? "back" : "forward",
          ...(boxMoves && { sceneChange: "" }),
        },
        () => {
          isOver = true;
          undo.forEach((f) => f());
        },
      );
      landing = old && over;
    });
  }

  /** The move to a skeleton: which visit it's for, and when the skeleton is in. */
  let skeleton: { visit: unknown; shown: Promise<unknown> } | undefined;
  const visit = () => router.latestLocation.state.__TSR_key;

  let isPage = false;
  router.startViewTransition = (swap) => {
    const page = async () => {
      isPage = true;
      try {
        await swap();
      } finally {
        isPage = false;
      }
    };
    const before =
      skeleton && skeleton.visit === visit() ? skeleton.shown : undefined;
    skeleton = undefined;
    // Taking away a title in mid-air would end the animation, so let it land first.
    return before ? before.then(() => landing).then(page) : move(page);
  };

  // The router's React half sets this on every render, so wrap whatever it sets. Outside
  // the call above, it's only used to show a skeleton.
  let swapNow = router.startTransition;
  const swapPage: typeof swapNow = (change, matches) => {
    if (isPage) return swapNow(change, matches);
    const swap = () => swapNow(change, matches);
    if (skeleton && skeleton.visit === visit())
      return skeleton.shown.then(swap);
    const shown = move(swap);
    skeleton = { visit: visit(), shown };
    return shown;
  };
  Object.defineProperty(router, "startTransition", {
    configurable: true,
    get: () => swapPage,
    set: (next: typeof swapNow) => {
      swapNow = next;
    },
  });
}

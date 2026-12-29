import { flushSync } from "react-dom";

/**
 * Changes the page from one scene to another (the search box in the middle of the home
 * page, or up in the header), carrying the box and Peep across. What moves is marked
 * `data-scene` and named in globals.css. Browsers without view transitions, and people
 * who asked for less motion, get the change on its own.
 *
 * `after` runs once the new scene is in the page and before anyone sees it.
 */
export function changeScene(change: () => void, after?: () => void) {
  const run = () => {
    flushSync(change);
    after?.();
  };
  if (
    !document.startViewTransition ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    run();
    return;
  }
  const root = document.documentElement;
  root.dataset.sceneChange = "";
  const scene = document.startViewTransition(run);
  // A newer change cuts this one short, which is fine.
  scene.ready.catch(() => {});

  // Until it settles, the browser gives every press to the page itself. The new scene
  // is there well before that, so finish early and pass the press on.
  const pressed = (e: MouseEvent) => {
    if (e.target !== root) return;
    scene.skipTransition();
    const under = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>("a, button, input, [tabindex]");
    under?.focus({ preventScroll: true });
    under?.click();
  };
  addEventListener("click", pressed);
  void scene.finished.finally(() => {
    removeEventListener("click", pressed);
    delete root.dataset.sceneChange;
  });
}

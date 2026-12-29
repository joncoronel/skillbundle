import { flushSync } from "react-dom";

/** Marks on <html> while a change runs. globals.css names what travels by them. */
export type SceneMarks = { sceneChange?: string; pageChange?: string };

let undoLast: (() => void) | undefined;

export const canAnimateScene = () =>
  typeof document.startViewTransition === "function" &&
  !matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Runs `update` in a view transition, with `marks` on <html> until it's over. `cleanUp`
 * runs then too, or sooner if a newer change cuts this one short. Resolves when it's over.
 */
export function runScene(
  update: () => void | Promise<void>,
  marks: SceneMarks,
  cleanUp?: () => void,
): Promise<void> {
  undoLast?.();
  const root = document.documentElement;
  Object.assign(root.dataset, marks);
  const scene = document.startViewTransition(update);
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
  const undo = () => {
    if (undoLast !== undo) return;
    undoLast = undefined;
    removeEventListener("click", pressed);
    delete root.dataset.sceneChange;
    delete root.dataset.pageChange;
    cleanUp?.();
  };
  undoLast = undo;
  return scene.finished.then(undo, undo);
}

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
  if (canAnimateScene()) void runScene(run, { sceneChange: "" });
  else run();
}

import { flushSync } from "react-dom";

/** Marks on <html> while a change runs. globals.css names what travels by them. */
export type SceneMarks = {
  sceneChange?: string;
  pageChange?: string;
  stepChange?: string;
};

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
      ?.closest<HTMLElement>("a, button, input, label, [tabindex]");
    const control = under instanceof HTMLLabelElement ? under.control : under;
    control?.focus({ preventScroll: true });
    // Not `click()`, which forgets that a key was held for a new tab.
    under?.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        detail: e.detail,
        clientX: e.clientX,
        clientY: e.clientY,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
      }),
    );
  };
  addEventListener("click", pressed);
  const undo = () => {
    if (undoLast !== undo) return;
    undoLast = undefined;
    removeEventListener("click", pressed);
    delete root.dataset.sceneChange;
    delete root.dataset.pageChange;
    delete root.dataset.stepChange;
    cleanUp?.();
  };
  undoLast = undo;
  return scene.finished.then(undo, undo);
}

/**
 * Changes the page from one scene to another (the search box in the middle of the home
 * page, or up in the header), carrying the box across. What takes part is marked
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

/**
 * Moves on to the next step of something on the same page. Its sheet, marked
 * `data-scene="sheet"`, turns into the next step's: it moves and changes size, and what's
 * on it fades. So do the words over it, marked `data-scene="sheet-words"`. The rest of the
 * page holds still. A sheet further up than the screen is
 * brought back on it.
 */
export function changeStep(change: () => void) {
  const sheet = () => document.querySelector<HTMLElement>("[data-scene=sheet]");
  const had = sheet() !== null;
  const run = () => {
    flushSync(change);
    const now = sheet();
    if (now && now.getBoundingClientRect().top < 0)
      now.scrollIntoView({ block: "start", behavior: "instant" });
    return had && now ? "on" : now ? "in" : "out";
  };
  if (!canAnimateScene()) {
    run();
    return;
  }
  void runScene(
    () => {
      document.documentElement.dataset.stepChange = run();
    },
    { stepChange: "on" },
  );
}

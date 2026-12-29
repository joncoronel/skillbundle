import { useCallback, useEffect } from "react";
import { atom, useAtomValue, useSetAtom } from "jotai";
import { useLocation } from "@tanstack/react-router";
import { useExplorerState } from "@/components/explorer-state";
import { changeScene } from "@/lib/scene";

/**
 * The home page has two scenes: the big search box, and the results with the box in the
 * header. A search or filter in the URL means the results. So does having got there
 * already: emptying the box to type something else mustn't throw you back.
 */
const stayAtom = atom(false);
/** Whether the big box has scrolled out of view, so the header offers its own. */
const heroGoneAtom = atom(false);

export const useSetHeroGone = () => useSetAtom(heroGoneAtom);

export function useHomeScene() {
  const isHome = useLocation({ select: (l) => l.pathname === "/" });
  const { searchActive, isRepo, clearAll, setParams } = useExplorerState();
  const stay = useAtomValue(stayAtom);
  const heroGone = useAtomValue(heroGoneAtom);
  const setStay = useSetAtom(stayAtom);
  const inResults = isHome && (searchActive || isRepo || stay);

  /** From the big box to the results. */
  const toResults = useCallback(
    (params: Parameters<typeof setParams>[0]) =>
      changeScene(
        () => {
          setStay(true);
          setParams(params, { history: "push" });
        },
        () => {
          scrollTo(0, 0);
          // Not on touch, where it would bring the keyboard back up.
          if (matchMedia("(pointer: fine)").matches) focusSearch();
        },
      ),
    [setParams, setStay],
  );

  const toHero = useCallback(
    () =>
      changeScene(
        () => {
          setStay(false);
          clearAll();
        },
        () => scrollTo(0, 0),
      ),
    [clearAll, setStay],
  );

  return { isHome, inResults, heroGone: isHome && heroGone, toResults, toHero };
}

/** Leaving the home page, or going back to a bare address, forgets the results. */
export function useForgetScene() {
  const setStay = useSetAtom(stayAtom);
  useEffect(() => {
    const back = () => {
      if (!location.search) setStay(false);
    };
    addEventListener("popstate", back);
    return () => {
      removeEventListener("popstate", back);
      setStay(false);
    };
  }, [setStay]);
}

/** Puts the cursor in whichever search box is on screen. */
export function focusSearch() {
  const inputs = document.querySelectorAll<HTMLInputElement>(
    "[data-search-input]",
  );
  const input = [...inputs].find((i) => i.offsetParent) ?? inputs[0];
  input?.focus();
  input?.setSelectionRange(input.value.length, input.value.length);
}

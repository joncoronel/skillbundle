import { useMemo } from "react";
import {
  notFound as routerNotFound,
  redirect as routerRedirect,
  useRouter as useTanStackRouter,
  useRouterState,
} from "@tanstack/react-router";

// `next/navigation` on TanStack Router: only the parts this app imports.

export function usePathname(): string {
  return useRouterState({ select: (s) => s.location.pathname });
}

export function useSearchParams(): URLSearchParams {
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  return useMemo(() => new URLSearchParams(searchStr), [searchStr]);
}

export function useRouter() {
  const router = useTanStackRouter();
  return useMemo(
    () => ({
      push: (href: string, opts?: { scroll?: boolean }) =>
        router.navigate({ href, resetScroll: opts?.scroll !== false }),
      replace: (href: string, opts?: { scroll?: boolean }) =>
        router.navigate({
          href,
          replace: true,
          resetScroll: opts?.scroll !== false,
        }),
      back: () => router.history.back(),
      forward: () => router.history.forward(),
      refresh: () => void router.invalidate(),
      prefetch: (href: string) =>
        void router.preloadRoute({ href } as never).catch(() => {}),
    }),
    [router],
  );
}

/**
 * The skill tab strip is the one caller: it wants the tab segment under the
 * skill layout, or null on Overview.
 */
const SKILL_TAB_SEGMENTS = new Set(["history", "stats", "security", "copies"]);
export function useSelectedLayoutSegment(): string | null {
  const last = usePathname().split("/").filter(Boolean).at(-1) ?? "";
  return SKILL_TAB_SEGMENTS.has(last) ? last : null;
}

export function notFound(): never {
  throw routerNotFound();
}

export function redirect(href: string): never {
  throw routerRedirect({ href });
}

import { startTransition, useCallback, useMemo, useRef } from "react";
import { useRouter, useRouterState } from "@tanstack/react-router";
import {
  renderQueryString,
  unstable_createAdapterProvider as createAdapterProvider,
} from "nuqs/adapters/custom";

/**
 * nuqs on TanStack Router, replacing `nuqs/adapters/tanstack-router`. Built on
 * nuqs's documented custom-adapter API (`nuqs/adapters/custom`).
 *
 * Why not the stock adapter: it navigates with `to: pathname + queryString`.
 * TanStack treats `to` as a path, so it collapses `//` everywhere in it
 * (`?repo=https://github.com/a/b` became `https:/github.com/a/b`, and Match
 * repo rejected its own sample) and, on routes with a dynamic segment, can
 * append a second query string. Both are open upstream as of nuqs 2.10.3:
 * https://github.com/47ng/nuqs/issues/1602 and /1590. This adapter writes the
 * finished URL (nuqs's own `renderQueryString`, the encoding Next got) straight
 * to the router's history, which commits it as is; the router then re-reads it
 * through `parsePlainSearch` (src/lib/plain-search.ts).
 *
 * Switch back to the stock adapter once #1602 and #1590 are fixed: it gets
 * every upstream fix for free, which this copy does not.
 *
 * Ported from the stock 2.10.3 adapter:
 * - The pending-navigation guard (nuqs #1433): while a navigation is pending,
 *   the outgoing page keeps reading its own query values rather than the
 *   destination's.
 *
 * Not ported, because it needs nuqs internals a custom adapter can't import:
 * - Clearing nuqs's queued URL writes on back/forward (`resetQueues` in the
 *   stock adapter's HistorySpy). The gap: pressing back within the moment a
 *   write is still queued (~50ms, longer while typing in search) can re-apply
 *   that write to the page you went back to.
 */
function useTanStackRouterAdapter(watchKeys: string[]) {
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  const hash = useRouterState({ select: (s) => s.location.hash });
  // The location the router has finished loading. It lags `location` while a
  // navigation is pending.
  const resolvedPathname = useRouterState({
    select: (s) => s.resolvedLocation?.pathname ?? s.location.pathname,
  });

  // nuqs #1433: remember the query of the page this component belongs to, and
  // keep returning it while a navigation away from that page is pending. Refs
  // written during render, as the stock adapter does: the value must be in
  // place for the same render that reads it.
  /* eslint-disable react-hooks/refs */
  const ownedPathnameRef = useRef(pathname);
  const cachedSearchRef = useRef(searchStr);
  const isPathStable = pathname === resolvedPathname;
  if (isPathStable) {
    ownedPathnameRef.current = pathname;
    cachedSearchRef.current = searchStr;
  }
  const activeSearchStr =
    !isPathStable && ownedPathnameRef.current !== pathname
      ? cachedSearchRef.current
      : searchStr;
  /* eslint-enable react-hooks/refs */

  const watched = watchKeys.join(",");
  const searchParams = useMemo(() => {
    const keys = new Set(watched.split(","));
    const out = new URLSearchParams();
    for (const [k, v] of new URLSearchParams(activeSearchStr)) {
      if (keys.has(k)) out.append(k, v);
    }
    return out;
  }, [activeSearchStr, watched]);

  const updateUrl = useCallback(
    (search: URLSearchParams, options: { history: "push" | "replace" }) => {
      const href =
        pathname + renderQueryString(search) + (hash ? `#${hash}` : "");
      startTransition(() => {
        if (options.history === "push") router.history.push(href);
        else router.history.replace(href);
      });
    },
    [router, pathname, hash],
  );

  // The router's current query, for nuqs's queued updates. Without it they
  // read window.location (nuqs #1636).
  const getSearchParamsSnapshot = useCallback(
    () => new URLSearchParams(router.state.location.searchStr),
    [router],
  );

  return {
    searchParams,
    updateUrl,
    getSearchParamsSnapshot,
    rateLimitFactor: 1,
  };
}

export const NuqsAdapter = createAdapterProvider(useTanStackRouterAdapter);

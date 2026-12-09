import type { Page } from "@playwright/test";
import { instant as nextInstant } from "@next/playwright";

/**
 * Which app the suite is running against: the Next app (default, what's live
 * today) or the TanStack Start app (`E2E_APP=start`, `pnpm e2e:start`; see
 * playwright.config.ts and docs/tanstack-start-migration.md).
 */
export const E2E_APP: "next" | "start" =
  process.env.E2E_APP === "start" ? "start" : "next";
export const isStart = E2E_APP === "start";

/**
 * `instant(page, fn, { baseURL })`: everything asserted inside `fn` must have
 * appeared without waiting on route data. Anything asserted after it may
 * stream in.
 *
 * - **Next:** `@next/playwright`'s helper, which pauses the navigation at its
 *   prefetched static shell.
 * - **Start:** the same guarantee in TanStack's terms. A route's data comes
 *   from server functions (`/_serverFn/...`, loaders and their hover
 *   preloads), and a client navigation shows the route's `pendingComponent`
 *   at once while they load (`defaultPendingMs: 0` in src/router.tsx). So for
 *   the length of `fn` every server-function request is held, and released
 *   when `fn` ends. A full page load still works inside the scope: its HTML is
 *   rendered on the server with the data already in it, which is the Start
 *   equivalent of a prerendered shell.
 *
 *   Held, not aborted: an aborted loader would render the error boundary,
 *   which is not what a slow network looks like. Live Convex queries and
 *   other fetches are not held, which matches Next's helper (it pauses the
 *   router, not the websocket).
 */
export async function instant(
  page: Page,
  fn: () => Promise<void>,
  options?: { baseURL?: string },
): Promise<void> {
  if (!isStart) return nextInstant(page, fn, options);

  const held: Array<() => Promise<void>> = [];
  let holding = true;
  const pattern = "**/_serverFn/**";
  const handler = (route: import("@playwright/test").Route) => {
    if (!holding) return route.continue();
    return new Promise<void>((resolve) => {
      held.push(() => route.continue().then(resolve, resolve));
    });
  };
  await page.route(pattern, handler);
  try {
    await fn();
  } finally {
    holding = false;
    await Promise.all(held.map((release) => release()));
    await page.unroute(pattern, handler);
  }
}

import type { Page, Route } from "@playwright/test";

/**
 * `instant(page, fn)`: everything asserted inside `fn` must have appeared
 * without waiting on route data. Anything asserted after it may stream in.
 *
 * A route's data comes from server functions (`/_serverFn/...`, loaders and
 * their hover preloads), and a client navigation shows the route's
 * `pendingComponent` at once while they load (`defaultPendingMs: 0` in
 * src/router.tsx). So for the length of `fn` every server-function request
 * is held, and released when `fn` ends. A full page load still works inside
 * the scope: its HTML is rendered on the server with the data already in it.
 *
 * Held, not aborted: an aborted loader would render the error boundary,
 * which is not what a slow network looks like. Live Convex queries and other
 * fetches are not held.
 *
 * (Written to the contract of `@next/playwright`'s `instant()`, which the
 * suite used against the Next app.)
 */
export async function instant(
  page: Page,
  fn: () => Promise<void>,
): Promise<void> {
  const held: Array<() => Promise<void>> = [];
  let holding = true;
  const pattern = "**/_serverFn/**";
  const handler = (route: Route) => {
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

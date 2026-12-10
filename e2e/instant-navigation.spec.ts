import { expect, test } from "@playwright/test";
import { instant } from "./instant";
import {
  BUNDLE_ID,
  GITHUB_ORG_PATH,
  GITHUB_REPO_PATH,
  GITHUB_SKILL_PATH,
  WELL_KNOWN_SOURCE_PATH,
} from "./fixtures";

/**
 * Instant-navigation guards.
 *
 * `instant(page, fn)` holds every route-data request (server functions) for
 * the duration of `fn` (see e2e/instant.ts), so anything asserted *inside* the
 * callback must have been available without waiting on route data. Anything
 * asserted *after* the callback is allowed to stream in.
 *
 * On a client navigation, `waitForURL` before asserting. Assertions on
 * shared selectors (`h1`, column headers) would otherwise match the *source*
 * page and pass for the wrong reason.
 *
 * These run against the staging build served by `vite preview`, not the dev
 * server. See `webServer` in playwright.config.ts.
 *
 * Selector note: this app's cubby-ui `Button render={<Link/>}` pattern produces
 * elements with role=button that navigate like links. Nav items and the skill
 * rows on `/` are buttons/checkboxes, not links — only the catalog listing rows
 * are real anchors. Assertions below reflect the actual accessibility tree, not
 * what the JSX looks like.
 */

/**
 * Generous timeout for assertions made *inside* an `instant()` scope.
 *
 * This does not weaken the guarantee. The navigation is paused for the whole
 * scope, so no amount of waiting lets server data through — if the content
 * weren't in the shell, the assertion would still fail at any timeout. All this
 * absorbs is local render/CPU scheduling, which is what made the client-nav
 * assertions flaky once the suite grew to three parallel projects.
 */
const SHELL_TIMEOUT = 15_000;

/**
 * The `/skills` pages are the only routes backed by Typesense rather than
 * Convex, so they are the only ones whose content depends on a secret the e2e
 * job may not have. Unset => the client-navigation spec skips, the way the
 * bundle spec skips on a missing `E2E_BUNDLE_ID`, instead of failing for a
 * reason unrelated to the commit. The pages still RENDER without it (the
 * loaders return empty, see src/lib/category-skills.ts); what is missing is rows.
 *
 * Only the CLIENT-NAVIGATION spec needs this. The hub's shell test asserts
 * tiles that render at zero, so it runs either way.
 */
const TYPESENSE_CONFIGURED = Boolean(process.env.VITE_TYPESENSE_HOST);

test.describe("initial load", () => {
  test("/ serves its hero in the shell", async ({ page }) => {
    await instant(page, async () => {
      await page.goto("/");
      // A hard load renders the real page on the server, so the hero is in
      // the first HTML rather than behind a skeleton.
      await expect(page.locator("h1")).toContainText(
        "Find the right skills. Stay on top of them.",
      );
    });
  });

  test("/compare serves its header in the shell", async ({ page }) => {
    await instant(page, async () => {
      await page.goto("/compare");
      await expect(page.locator("h1")).toContainText("Compare.");
      await expect(
        page.getByText("Installs, rank, audits, and docs side by side"),
      ).toBeVisible();
    });
  });

  test("/dashboard serves its masthead in the shell", async ({ page }) => {
    // Public since signed-out bundles live in the browser. The shell holds no
    // user data either way; the masthead is what must not wait on auth.
    await instant(page, async () => {
      await page.goto("/dashboard");
      await expect(page.locator("h1")).toContainText("Your setup.");
    });
  });

  test("/official serves its header in the shell", async ({ page }) => {
    await instant(page, async () => {
      await page.goto("/official");
      await expect(page.locator("h1")).toContainText("Official.");
      await expect(
        page.getByText("Skills published by the companies and organizations"),
      ).toBeVisible();
      // The publisher rows are in the first HTML too, not just the header:
      // `getCuratedOwners` is the route's server data, so a hard load renders
      // the whole list on the server.
      await expect(
        page.getByRole("link", { name: /\d+ repos?\b/ }).first(),
      ).toBeVisible();
    });
  });

  // /add and /pricing have no server data today, so these pass trivially.
  // That's the point: they're cheap tripwires. If someone moves either page's
  // content behind a server-function call made from the browser, these start
  // failing.
  test("/add serves its header in the shell", async ({ page }) => {
    await instant(page, async () => {
      await page.goto("/add");
      await expect(page.locator("h1")).toContainText("Add a skill.");
      await expect(
        page.getByText("Paste its skills.sh link or its GitHub repo"),
      ).toBeVisible();
      // The page's own content, not just its header. The two assertions above
      // predate the redesign and cover the one part that never had a reason
      // to leave the shell, so they would stay green if the entry preview or
      // the outcomes list were moved behind a hydration flag.
      await expect(page.getByText("appears here as you paste")).toBeVisible();
      await expect(
        page.getByText("On skills.sh", { exact: true }),
      ).toBeVisible();
    });
  });

  test("/pricing serves its header and plans in the shell", async ({
    page,
  }) => {
    await instant(page, async () => {
      await page.goto("/pricing");
      await expect(page.locator("h1")).toContainText(
        "Watch for free. Pay for scale.",
      );
      await expect(page.getByText("security warnings included")).toBeVisible();
    });
  });

  test("/skills serves its header and tiles in the shell", async ({ page }) => {
    // NOT skipped without Typesense: the hub renders all 28 tiles at zero, so
    // the h1 and the Frontend tile are there either way.
    await instant(page, async () => {
      await page.goto("/skills");
      await expect(page.locator("h1")).toContainText("Skills by category");
      // The tiles too, not just the header. `getCategoryCounts` is the
      // route's server data, so a hard load renders the tiles on the server,
      // the same reason /official's publisher rows are asserted above. If
      // someone moves the counts to a fetch from the browser, this goes red.
      await expect(page.getByRole("link", { name: /^Frontend/ })).toBeVisible();
    });
  });

  test("skill detail serves title and actions in the shell", async ({
    page,
  }) => {
    await instant(page, async () => {
      await page.goto(GITHUB_SKILL_PATH);
      // A hard load renders the real page on the server. The masthead's
      // breadcrumb and h1 are skill-specific, so they are NOT asserted: an
      // earlier version of this test asserted the h1 and would have gone red
      // on a healthy route the day the pinned skill left the catalog.
      //
      // Both strings belong to the Overview, in the real page and in its
      // skeleton alike: the "Documentation" heading and its "SKILL.md" meta.
      // The tab labels are deliberately NOT asserted here; the masthead
      // draws them whether or not the Overview renders.
      await expect(
        page.locator("*:visible", { hasText: /^Documentation$/ }).first(),
      ).toBeVisible();
      await expect(
        page.locator("*:visible", { hasText: /^SKILL\.md$/ }).first(),
      ).toBeVisible();
    });
  });

  test("skill history tab serves its section server-rendered", async ({
    page,
  }) => {
    // History is server-rendered with the rest of the tab rather than fetched
    // by the section itself. It used to defer behind an IntersectionObserver
    // and then open its own Convex subscription, which meant a second spinner
    // after the page had already loaded, plus layout shift as the section grew
    // from empty, to spinner, to list.
    //
    // The assertion that actually distinguishes the two: the section has real
    // content *without scrolling or clicking*. Matching either the populated
    // or the empty state keeps this independent of whether this particular
    // skill has recorded versions.
    await page.goto(`${GITHUB_SKILL_PATH}/history`);
    await expect(page.locator("#history")).toContainText(
      /Nothing has changed yet|View changes|Earliest recorded version/,
    );
    await expect(page.getByText("Loading history")).toHaveCount(0);
  });

  test("org listing serves its column headers in the shell", async ({
    page,
  }) => {
    await instant(page, async () => {
      await page.goto(GITHUB_ORG_PATH);
      // The column headers appear in both OrgListSkeleton and the real
      // list, so they hold whichever one is on screen.
      // NOT asserting an absent <h1> here, even though this route's
      // pendingComponent has none. A direct load renders the real page on
      // the server, h1 and all; the pendingComponent only shows on a
      // *client* navigation, which is where the shell tripwire lives (see
      // the client-navigation block below).
      await expect(page.getByText("Source", { exact: true })).toBeVisible();
      await expect(page.getByText("Installs", { exact: true })).toBeVisible();
    });
  });

  test("source listing serves its column headers in the shell", async ({
    page,
  }) => {
    await instant(page, async () => {
      await page.goto(WELL_KNOWN_SOURCE_PATH);
      // "Skill", not "Source" — this route's header differs from `/[org]`'s,
      // which is exactly why the org guards do not cover it.
      await expect(page.getByText("Skill", { exact: true })).toBeVisible();
      await expect(page.getByText("Installs", { exact: true })).toBeVisible();
    });
  });
});

test.describe("client navigation", () => {
  test("/official -> /[org] commits its shell instantly", async ({ page }) => {
    await page.goto("/official");

    // Discovered, not pinned: read a real publisher row so the test follows
    // the actual user path and can't rot when the curated list changes.
    //
    // Filtered to a non-`/site/` href on purpose. `ownerHref` sends any owner
    // containing a dot to `/site/[source]` (src/lib/skill-urls.ts), and `/official`
    // mixes both kinds of publisher in one list — so an unfiltered `.first()`
    // can land on a different route whose shell says "Skill", not "Source",
    // and fail while claiming to test `/[org]`. That route has its own test
    // below.
    const publisher = page
      .getByRole("link", { name: /\d+ repos?\b/ })
      .and(page.locator(':not([href^="/site/"])'))
      .first();
    await expect(publisher).toBeVisible();
    const href = await publisher.getAttribute("href");
    expect(href).toBeTruthy();

    await instant(page, async () => {
      await publisher.click();
      await page.waitForURL((url) => url.pathname === href);
      // `:visible` so an unscoped locator can't match the page being
      // navigated away from while any of it is still in the DOM. (On Next,
      // Cache Components kept the outgoing route mounted under <Activity>.)
      await expect(
        page.locator("span:visible", { hasText: /^Source$/ }).first(),
      ).toBeVisible({ timeout: SHELL_TIMEOUT });
      await expect(
        page.locator("span:visible", { hasText: /^Installs$/ }).first(),
      ).toBeVisible({ timeout: SHELL_TIMEOUT });

      // The suite's tripwire, and it has to be a *client* navigation.
      //
      // Every positive assertion in this file is equally true of a fully
      // loaded page. If `instant()` stopped holding anything (say its
      // server-function URL pattern no longer matched, or the data was
      // already in the React Query cache), they would all still pass and
      // report green.
      //
      // An absent <h1> can catch that: the h1 is `{org}` from the loaded
      // page, and the route's pendingComponent draws none, so it only
      // arrives once the held request is released.
      //
      // The wait is load-bearing, and this was wrong once without it. A bare
      // `toHaveCount(0)` is satisfied by "has not rendered yet", which is true
      // whether or not anything is held for the first instant after
      // `waitForURL` — verified (on the Next app) by running this suite with
      // the hold inert, where it passed happily. Holding for a beat first is
      // what separates them: with the hold engaged the data never arrives, so
      // the h1 is still absent; without it, the navigation has long since
      // completed and the h1 is on screen.
      await page.waitForTimeout(1500);
      await expect(page.locator("h1:visible")).toHaveCount(0);
    });

    // ...and the h1 arrives once the held requests are released.
    await expect(page.locator("h1:visible")).toBeVisible();
  });

  // `/site/[source]` needs its own guard. Its shell is NOT interchangeable
  // with `/[org]`'s: the column header is "Skill", the loader differs, and the
  // route is reached by a different link shape on `/official`.
  test("/official -> /site/[source] commits its shell instantly", async ({
    page,
  }) => {
    await page.goto("/official");

    const wellKnown = page.locator('a[href^="/site/"]').first();
    test.skip(
      (await wellKnown.count()) === 0,
      "no well-known publisher in the curated list",
    );
    const href = await wellKnown.getAttribute("href");
    expect(href).toBeTruthy();

    await instant(page, async () => {
      await wellKnown.click();
      await page.waitForURL((url) => url.pathname === href);
      await expect(
        page.locator("span:visible", { hasText: /^Skill$/ }).first(),
      ).toBeVisible({ timeout: SHELL_TIMEOUT });
      await expect(
        page.locator("span:visible", { hasText: /^Installs$/ }).first(),
      ).toBeVisible({ timeout: SHELL_TIMEOUT });
    });
  });

  // The deepest hop of the primary traversal. The shell a client navigation
  // into a skill page commits is `SkillLayoutPending`
  // (src/lib/skill-routes.tsx): the masthead skeleton (tab labels as real text)
  // plus the Overview's skeleton. This asserts that shell commits with real
  // structure — the "Documentation" heading and its "SKILL.md" meta, which only
  // the Overview skeleton renders — rather than the navigation blocking.
  test("/[org]/[repo] -> skill detail commits its shell instantly", async ({
    page,
  }) => {
    await page.goto(GITHUB_REPO_PATH);

    const skill = page.locator(`a[href^="${GITHUB_REPO_PATH}/"]`).first();
    await expect(skill).toBeVisible();
    const href = await skill.getAttribute("href");
    expect(href).toBeTruthy();

    await instant(page, async () => {
      await skill.click();
      await page.waitForURL((url) => url.pathname === href);
      await expect(
        page.locator("*:visible", { hasText: /^Documentation$/ }).first(),
      ).toBeVisible({ timeout: SHELL_TIMEOUT });
      await expect(
        page.locator("*:visible", { hasText: /^SKILL\.md$/ }).first(),
      ).toBeVisible({ timeout: SHELL_TIMEOUT });
    });
  });

  // Switching tabs must feel like tabs: the layout (masthead + strip) persists
  // and only the region below the strip changes. Every tab reads the page's
  // one React Query entry, so the switch fetches nothing and History renders
  // at once. Its section heading and provenance line are real text — neither
  // depends on the skill's data.
  test("skill overview -> history tab commits its shell instantly", async ({
    page,
  }) => {
    await page.goto(GITHUB_SKILL_PATH);

    // role=tab, not link: the strip is Base UI Tabs with each trigger rendered
    // as a <Link>, so the anchor carries the tab role. That also keeps this
    // from matching the record card's own "History" link in the sidebar.
    const historyTab = page.getByRole("tab", { name: "History" });
    await expect(historyTab).toBeVisible();

    await instant(page, async () => {
      await historyTab.click();
      await page.waitForURL(
        (url) => url.pathname === `${GITHUB_SKILL_PATH}/history`,
      );
      await expect(
        page.locator("#history h2:visible", { hasText: /^History$/ }).first(),
      ).toBeVisible({ timeout: SHELL_TIMEOUT });
      await expect(
        page.getByText("Not written by the skill's author", { exact: false }),
      ).toBeVisible({ timeout: SHELL_TIMEOUT });
    });
  });

  test("/skills -> a category commits its shell instantly", async ({
    page,
  }) => {
    test.skip(!TYPESENSE_CONFIGURED, "VITE_TYPESENSE_HOST not set");
    await page.goto("/skills");

    // Discovered, not pinned: click a real tile so the test follows the user
    // path. Frontend is the second-largest category and its key is
    // single-word, so its slug is stable across a CATEGORIES_VERSION bump.
    const tile = page.getByRole("link", { name: /^Frontend/ });
    await expect(tile).toBeVisible();
    const href = await tile.getAttribute("href");
    expect(href).toBe("/skills/frontend");

    await instant(page, async () => {
      await tile.click();
      await page.waitForURL((url) => url.pathname === href);

      // What the route's pendingComponent draws: the two fixed breadcrumb
      // crumbs and the list's column headers. `:visible` so an unscoped
      // locator can't match /skills itself (see the /[org] test).
      await expect(
        page.locator("a:visible", { hasText: /^Categories$/ }).first(),
      ).toBeVisible({ timeout: SHELL_TIMEOUT });
      await expect(
        page.locator("span:visible", { hasText: /^Installs$/ }).first(),
      ).toBeVisible({ timeout: SHELL_TIMEOUT });

      // The tripwire, and the assertion this route's FIRST guard was missing.
      // That one asserted the h1 on a direct load, where the page renders
      // correctly whether or not a navigation shell exists — so it stayed
      // green while every client navigation into a category blocked.
      //
      // The h1 is `{label} skills` from the loaded page, and the
      // pendingComponent draws none, so it must be absent while the
      // navigation is held. The
      // wait before asserting is load-bearing for the same reason the /[org]
      // test documents: a bare toHaveCount(0) is also satisfied by "has not
      // rendered yet".
      await page.waitForTimeout(1500);
      await expect(page.locator("h1:visible")).toHaveCount(0);
    });

    // ...and the h1 arrives once the held requests are released.
    await expect(page.locator("h1:visible")).toContainText("Frontend skills");
  });

  test("/[org] -> /[org]/[repo] commits its shell instantly", async ({
    page,
  }) => {
    await page.goto(GITHUB_ORG_PATH);

    const repo = page
      .locator(
        `main a[href^="${GITHUB_ORG_PATH}/"], a[href^="${GITHUB_ORG_PATH}/"]`,
      )
      .first();
    await expect(repo).toBeVisible();
    const href = await repo.getAttribute("href");
    expect(href).toBeTruthy();

    await instant(page, async () => {
      await repo.click();
      await page.waitForURL((url) => url.pathname === href);
      // The repo listing's column header is "Skill" (the org listing's is
      // "Source") — asserting the wrong one passes against the stale page.
      //
      // `:visible` matters: an unscoped locator could match the outgoing
      // page's DOM and report "hidden" (see the /[org] test).
      await expect(
        page.locator("span:visible", { hasText: /^Skill$/ }).first(),
      ).toBeVisible({ timeout: SHELL_TIMEOUT });
    });
  });
});

test.describe("bundle route", () => {
  // Guards the share-link path: a signed-out stranger opening a public bundle
  // is the traffic this route exists for.
  test("public bundle commits a shell before its data", async ({ page }) => {
    test.skip(!BUNDLE_ID, "E2E_BUNDLE_ID not set");

    // The Worker renders a public bundle on the server with the bundle in
    // it (src/server/bundle-page.ts), so the first HTML already holds its
    // heading: there is no skeleton stage to see. Held server functions prove
    // it needed no client fetch to get there.
    await instant(page, async () => {
      await page.goto(`/bundle/${BUNDLE_ID}`);
      await expect(page.locator("h1")).toBeVisible({
        timeout: SHELL_TIMEOUT,
      });
    });
  });
});

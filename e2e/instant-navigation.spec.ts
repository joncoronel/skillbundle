import { expect, test, type Locator, type Page } from "@playwright/test";
import { instant } from "./instant";
import {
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
 * These run against the staging build served by `vite preview`, not the dev server
 * (`webServer` in playwright.config.ts).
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
 * the database, so they are the only ones whose content depends on a secret the e2e
 * job may not have. Unset => the client-navigation spec skips instead of
 * failing for a reason unrelated to the commit. The pages still RENDER without it (the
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
        "Take a peep before you install it.",
      );
    });
  });

  test("/compare serves its header in the shell", async ({ page }) => {
    await instant(page, async () => {
      await page.goto("/compare");
      await expect(page.locator("h1")).toContainText("Compare skills");
      await expect(
        page.getByText("Installs, audits and files, for up to three"),
      ).toBeVisible();
    });
  });

  test("/official serves its header in the shell", async ({ page }) => {
    await instant(page, async () => {
      await page.goto("/official");
      await expect(page.locator("h1")).toContainText("Official publishers");
      await expect(
        page.getByText("Skills from the companies that make the tools"),
      ).toBeVisible();
      // The publisher rows are in the first HTML too, not just the header:
      // `getCuratedOwners` is the route's server data, so a hard load renders
      // the whole list on the server.
      await expect(
        page
          .getByRole("main")
          .getByRole("link", { name: /\d+ skills?\b/ })
          .first(),
      ).toBeVisible();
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

  test("a skill's page has all of its parts in the first HTML", async ({
    page,
  }) => {
    await instant(page, async () => {
      await page.goto(GITHUB_SKILL_PATH);
      for (const title of ["Installs", "Security", "Changes", "The skill file"])
        await expect(page.getByRole("heading", { name: title })).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Copy install command" }),
      ).toBeVisible();
      // The versions come with the page. Only a diff is fetched later.
      await expect(page.locator("#history")).toContainText(
        /Nothing has changed since|changes? since/,
      );
    });
  });

  test("listings have their skills in the first HTML", async ({ page }) => {
    await instant(page, async () => {
      await page.goto(GITHUB_ORG_PATH);
      await expect(
        page.locator(`main a[href="${GITHUB_REPO_PATH}"]`),
      ).toBeVisible();
      await page.goto(WELL_KNOWN_SOURCE_PATH);
      await expect(
        page.locator(`main a[href^="${WELL_KNOWN_SOURCE_PATH}/"]`).first(),
      ).toBeVisible();
    });
  });
});

/**
 * Clicks a link and checks that the next page's loading state shows at once, while its
 * data is held, and that the page itself follows.
 *
 * No `h1` while it's held is what makes this a test: loading states have none, so one
 * there would mean nothing was held and everything else here proved nothing. The wait
 * before looking matters, since "not yet" is also none.
 */
async function showsItsShell(page: Page, link: Locator) {
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  expect(href).toBeTruthy();
  await instant(page, async () => {
    await link.click();
    await page.waitForURL((url) => url.pathname === href);
    await expect(
      page.locator("main [data-slot=skeleton]:visible").first(),
    ).toBeVisible({ timeout: SHELL_TIMEOUT });
    await page.waitForTimeout(1500);
    await expect(page.locator("h1:visible")).toHaveCount(0);
  });
  await expect(page.locator("h1:visible")).toBeVisible();
}

test.describe("client navigation", () => {
  // Links are found on the page rather than written here, so they're real ones.
  test("publishers to an org", async ({ page }) => {
    await page.goto("/official");
    await showsItsShell(
      page,
      page.locator(`main a[href="${GITHUB_ORG_PATH}"]`).first(),
    );
  });

  test("publishers to a site", async ({ page }) => {
    await page.goto("/official");
    await showsItsShell(page, page.locator('main a[href^="/site/"]').first());
  });

  test("an org to a repo", async ({ page }) => {
    await page.goto(GITHUB_ORG_PATH);
    await showsItsShell(
      page,
      page.locator(`main a[href^="${GITHUB_ORG_PATH}/"]`).first(),
    );
  });

  test("a repo to a skill", async ({ page }) => {
    await page.goto(GITHUB_REPO_PATH);
    await showsItsShell(
      page,
      page.locator(`main a[href^="${GITHUB_REPO_PATH}/"]`).first(),
    );
  });

  test("categories to a category", async ({ page }) => {
    test.skip(!TYPESENSE_CONFIGURED, "VITE_TYPESENSE_HOST not set");
    await page.goto("/skills");
    await showsItsShell(page, page.getByRole("link", { name: /^Frontend/ }));
  });
});

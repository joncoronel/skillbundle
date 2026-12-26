import { expect, test } from "@playwright/test";

/**
 * `/dev` and `/dev/add-skill`, the admin-only routes, signed in.
 *
 * A signed-in non-admin gets the site's 404 (src/components/dev-auth.tsx), so
 * they are not told what the route is. That is testable with the ordinary test
 * user and runs on every CI job.
 *
 * The admin view needs the test user's address in Convex's `ADMIN_EMAILS`,
 * which is a deployment config change, so it is opt-in via E2E_ADMIN=1 rather
 * than assumed. Without it those tests skip instead of failing.
 */

const IS_ADMIN = process.env.E2E_ADMIN === "1";

test.describe("admin gate", () => {
  for (const route of ["/dev", "/dev/add-skill"]) {
    test(`${route} is hidden from a signed-in non-admin`, async ({ page }) => {
      test.skip(IS_ADMIN, "test user is configured as an admin");

      await page.goto(route);

      await expect(page.locator("h1")).toContainText("Not in the index.");
    });
  }
});

test.describe("admin view", () => {
  test.skip(!IS_ADMIN, "set E2E_ADMIN=1 with an admin test user");

  test("/dev renders stats for an admin", async ({ page }) => {
    await page.goto("/dev");
    await expect(page).toHaveURL(/\/dev$/);
    await expect(
      page.getByRole("heading", { name: "Skill Sync Monitor" }),
    ).toBeVisible();
  });

  test("/dev/add-skill renders its form for an admin", async ({ page }) => {
    await page.goto("/dev/add-skill");
    await expect(page).toHaveURL(/\/dev\/add-skill$/);
    await expect(
      page.getByRole("heading", { name: "Add Skill Manually" }),
    ).toBeVisible();
  });
});

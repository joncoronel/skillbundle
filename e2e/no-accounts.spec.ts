import { expect, test } from "@playwright/test";
import { GITHUB_ORG_PATH, GITHUB_SKILL_PATH } from "./fixtures";

/**
 * The public site has no accounts (removed Dec 2026).
 *
 * Two things break without an error: Clerk creeping back into a file every page
 * loads, and an old address falling through to `/$org`, which would look for a
 * GitHub org named "pricing".
 */

test("no public page talks to Clerk", async ({ page }) => {
  const clerk: string[] = [];
  page.on("request", (r) => {
    if (/clerk/i.test(new URL(r.url()).host)) clerk.push(r.url());
  });
  for (const path of ["/", "/compare", GITHUB_SKILL_PATH]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect(clerk).toEqual([]);
});

test("/dev offers an admin sign-in and no way to sign up", async ({ page }) => {
  await page.goto("/dev");
  await expect(page.getByRole("heading", { name: /sign in/i })).toBeVisible();
  // Clerk keeps the link in the DOM; dev-auth.tsx hides it.
  await expect(page.getByText(/sign up/i)).not.toBeVisible();
});

test.describe("old addresses", () => {
  for (const path of [
    "/pricing",
    "/dashboard",
    "/settings",
    "/add",
    "/sign-in?redirect_url=%2Fdashboard",
    "/sign-up/sso-callback",
    "/bundle/abc123",
  ]) {
    test(`${path} redirects home`, async ({ request }) => {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status()).toBe(301);
      expect(new URL(response.headers().location).pathname).toBe("/");
    });
  }

  test("a real org or repo is not caught by them", async ({ request }) => {
    // `/add/<repo>` belongs to a GitHub org that could exist.
    for (const path of [GITHUB_ORG_PATH, "/add/some-repo"]) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).not.toBe(301);
    }
  });
});

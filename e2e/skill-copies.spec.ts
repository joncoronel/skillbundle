import { expect, test } from "@playwright/test";
import { COPIES_SKILL_PATH, GITHUB_SKILL_PATH } from "./fixtures";

/** The Copies part of a skill's page: everywhere the same file is published. */
test.describe("copies", () => {
  test("rank this skill among its copies, each with its installs", async ({
    page,
  }) => {
    await page.goto(COPIES_SKILL_PATH);
    const rows = page.locator("#copies li");
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: "This page" })).toHaveCount(1);
    await expect(rows.filter({ hasText: /installs/ })).toHaveCount(3);
    // Most installed first.
    await expect(rows.first()).toContainText("acme/new-name");
  });

  test("link to the other copies, and not to this page", async ({ page }) => {
    await page.goto(COPIES_SKILL_PATH);
    const links = page.locator("#copies li a");
    await expect(links).toHaveCount(2);
    const href = await links.first().getAttribute("href");
    expect(href).not.toBe(COPIES_SKILL_PATH);
    await links.first().click();
    await page.waitForURL((url) => url.pathname === href);
  });

  test("aren't there for a skill with none", async ({ page }) => {
    await page.goto(GITHUB_SKILL_PATH);
    await expect(page.locator("#similar")).toBeAttached();
    await expect(page.locator("#copies")).toHaveCount(0);
  });
});

test.describe("old tab addresses", () => {
  for (const tab of ["history", "stats", "security", "copies"]) {
    test(`/${tab} redirects to that part of the page`, async ({ request }) => {
      for (const path of [COPIES_SKILL_PATH, "/site/open.feishu.cn/lark-doc"]) {
        const response = await request.get(`${path}/${tab}`, {
          maxRedirects: 0,
        });
        expect(response.status()).toBe(301);
        const { pathname, hash } = new URL(
          response.headers().location,
          response.url(),
        );
        expect(pathname + hash).toBe(`${path}#${tab}`);
      }
    });
  }

  test("a skill called security keeps its own page", async ({ request }) => {
    const response = await request.get("/some-org/some-repo/security", {
      maxRedirects: 0,
    });
    expect(response.status()).not.toBe(301);
  });
});

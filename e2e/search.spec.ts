import { expect, test } from "@playwright/test";
import { GITHUB_SKILL_PATH } from "./fixtures";

/**
 * The search box: big in the middle of the home page, and in the header once it's used
 * (src/lib/home-scene.ts). What it finds comes from the search engine, so these only
 * look at where the box is and what the address says.
 */

const box = "[data-search-input]:visible";

test("searching moves the box to the header, and Back returns it", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await expect(page.locator(`main ${box}`)).toBeVisible();
  await expect(page.locator(`header ${box}`)).toHaveCount(0);

  await page.locator(box).fill("find");
  await page.locator(box).press("Enter");
  await expect(page).toHaveURL(/\?q=find$/);
  await expect(page.locator(`header ${box}`)).toHaveValue("find");
  await expect(page.locator(`main ${box}`)).toHaveCount(0);
  await expect(page.locator(box)).toBeFocused();

  // Emptying it to type something else stays on the results.
  await page.locator(box).fill("");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(`header ${box}`)).toBeFocused();

  await page.locator(box).fill("write");
  await expect(page).toHaveURL(/\?q=write$/);
  await page.goBack();
  await expect(page.locator(`main ${box}`)).toBeVisible();
});

test("the logo goes back to the big box", async ({ page }) => {
  await page.goto("/?q=find");
  await page.waitForLoadState("networkidle");
  await page
    .getByRole("banner")
    .getByRole("link", { name: "Skillpeep" })
    .click();
  await expect(page.locator(`main ${box}`)).toBeVisible();
  await expect(page.locator(box)).toHaveValue("");
});

test("from another page, it goes to the results", async ({ page }) => {
  await page.goto(GITHUB_SKILL_PATH);
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("/");
  await expect(page.locator(box)).toBeFocused();
  await page.keyboard.type("lark");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/\?q=lark$/);
  await expect(page.locator(`header ${box}`)).toHaveValue("lark");
});

test("a GitHub link asks for a repo match", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.locator(box).fill("https://github.com/");
  await page.locator(box).fill("https://github.com/shadcn-ui/ui");
  await page.locator(box).press("Enter");
  await expect(page).toHaveURL(/mode=repo/);
});

test("a row opens in place, and nothing else moves", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const looks = page.getByRole("button", { name: /^Quick look at / });
  await looks.nth(0).click();
  await expect(looks.nth(0)).toHaveAttribute("aria-expanded", "true");
  await expect(
    page
      .getByRole("region", { name: /find-skills/ })
      .getByText("npx skills add vercel-labs/skills --skill find-skills"),
  ).toBeVisible();

  // The next row down: neither it nor its button may move when it opens.
  const add = page.getByRole("button", { name: /^Add / }).nth(1);
  // Scrolled to first, or the click below does it and that counts as moving.
  await add.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(500);
  const before = await add.boundingBox();
  await looks.nth(1).click();
  await expect(looks.nth(1)).toHaveAttribute("aria-expanded", "true");
  await expect(looks.nth(0)).toHaveAttribute("aria-expanded", "true");
  await page.waitForTimeout(500);
  expect(await add.boundingBox()).toEqual(before);
  await expect(page).toHaveURL(/\/$/);
});

test("a publisher is suggested by a few letters of the name", async ({
  page,
}) => {
  test.skip(!process.env.VITE_TYPESENSE_HOST, "VITE_TYPESENSE_HOST not set");
  // A made-up answer: no skill, and one publisher the seeded catalog has.
  await page.route("**/multi_search", (route) =>
    route.fulfill({
      json: {
        results: [
          { found: 0, page: 1, hits: [] },
          {
            found: 1,
            page: 1,
            grouped_hits: [
              {
                found: 12,
                hits: [
                  { document: { owner: "vercel-labs", installs: 4_000_000 } },
                ],
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.locator(box).fill("verc");
  const offer = page.getByRole("option", { name: /vercel-labs/ });
  await expect(offer).toContainText("Publisher");
  await expect(offer).toContainText("12 skills");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/vercel-labs$/);
});

import { expect, test, type Page } from "@playwright/test";
import { GITHUB_REPO_PATH, GITHUB_SKILL_PATH } from "./fixtures";
import { instant } from "./instant";

/**
 * The name that was clicked travels to the next page's title, and back
 * (src/lib/page-transition.ts). It hooks into how the router swaps pages, so an update to
 * the router can stop it without breaking anything else. That is what these catch.
 */

/** Notes every part that moves in a view transition. A group only gets an animation of its
 *  own when both the old and the new page have it. */
async function watch(page: Page) {
  await page.evaluate(() => {
    const seen = new Set<string>();
    Object.assign(window, { seen });
    const look = () => {
      for (const { effect } of document.getAnimations()) {
        const part = (effect as KeyframeEffect).pseudoElement;
        if (part?.startsWith("::view-transition")) seen.add(part);
      }
      requestAnimationFrame(look);
    };
    look();
  });
}
const seen = (page: Page) =>
  page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);

const TITLE = "::view-transition-group(title)";
const PAGE = "::view-transition-new(root)";
const row = (page: Page) =>
  page.locator(`main li a[href="${GITHUB_SKILL_PATH}"]`).first();

test("a skill's name travels to its page and back", async ({ page }) => {
  await page.goto(GITHUB_REPO_PATH);
  await watch(page);
  await row(page).click();
  await expect(page.locator("h1")).toHaveText("find-skills");
  await expect.poll(() => seen(page)).toContain(TITLE);

  await watch(page);
  await page.goBack();
  await expect(row(page)).toBeVisible();
  await expect.poll(() => seen(page)).toContain(TITLE);
});

test("the name is there before the page's data", async ({ page }) => {
  await page.goto(GITHUB_REPO_PATH);
  await watch(page);
  await instant(page, async () => {
    await row(page).click();
    await expect(
      page.locator(`main div[aria-hidden] [data-title="${GITHUB_SKILL_PATH}"]`),
    ).toHaveText("find-skills");
    await expect.poll(() => seen(page)).toContain(TITLE);
  });
  await expect(page.locator("h1")).toHaveText("find-skills");
});

test("the search box travels between home and the header", async ({ page }) => {
  await page.goto("/");
  await watch(page);
  await page.locator('main a[href="/skills"]').click();
  await expect(page.locator("h1")).toHaveText("Skills by category");
  await expect
    .poll(() => seen(page))
    .toContain("::view-transition-group(search)");
  // Its button rides along, and doesn't pop in afterwards.
  expect(await seen(page)).toContain("::view-transition-group(go)");
  // Only the box. Peep ducks behind it, and the logo was in the header all along.
  expect(await seen(page)).not.toContain("::view-transition-group(peep)");
});

test("a change to the address on the same page doesn't move it", async ({
  page,
}) => {
  await page.goto("/");
  await watch(page);
  await page.getByRole("button", { name: "Trending" }).click();
  await expect(page).toHaveURL(/view=trending/);
  await page.waitForTimeout(300);
  expect(await seen(page)).toEqual([]);
});

test("with less motion, pages only change", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(GITHUB_REPO_PATH);
  await watch(page);
  await row(page).click();
  await expect(page.locator("h1")).toHaveText("find-skills");
  expect(await seen(page)).not.toContain(PAGE);
});

test("the search box lands with its shadow already on", async ({ page }) => {
  await page.goto("/skills");
  await page.waitForLoadState("networkidle");
  // Every shadow the big box has while it's still, from the first frame it's there.
  await page.evaluate(() => {
    const shadows = new Set<string>();
    Object.assign(window, { shadows });
    const look = () => {
      const box = document.querySelector("main [data-scene=search]");
      if (box && !document.documentElement.matches(":active-view-transition"))
        shadows.add(getComputedStyle(box).boxShadow);
      requestAnimationFrame(look);
    };
    look();
  });
  await watch(page);
  await page.getByRole("banner").locator('a[href="/"]').first().click();
  await expect
    .poll(() => seen(page))
    .toContain("::view-transition-group(search)");
  // Its button rides along, and doesn't pop in afterwards.
  expect(await seen(page)).toContain("::view-transition-group(go)");
  const shadows = () =>
    page.evaluate(() => [
      ...(window as unknown as { shadows: Set<string> }).shadows,
    ]);
  await expect.poll(async () => (await shadows()).length).toBeGreaterThan(0);
  // Longer than the fade it used to have.
  await page.waitForTimeout(400);
  expect(await shadows()).toHaveLength(1);
});

import { expect, test } from "@playwright/test";
import { HISTORY_SKILL_PATH } from "./fixtures";

/** The list beside a skill's page, and the lens on it (src/components/skill-sections.tsx). */

const LENS = ".lens-lift > div";

test.beforeEach(async ({ page }) => {
  await page.goto(HISTORY_SKILL_PATH);
  // Placed once hydrated.
  await expect(page.locator(LENS)).toHaveCSS("opacity", "1");
});

test("a section's link goes to it", async ({ page }) => {
  const list = page.getByRole("navigation", { name: "On this page" });
  await list.getByRole("link", { name: "Changes" }).click();
  await expect(page).toHaveURL(/#history$/);
  await expect(page.locator("#history")).toBeInViewport();
  await expect(list.getByRole("link", { name: "Changes" })).toHaveAttribute(
    "aria-current",
    "location",
  );
});

test("dragging the lens moves the page", async ({ page }) => {
  const list = page.getByRole("navigation", { name: "On this page" });
  const first = (await list.getByRole("link").first().boundingBox())!;
  const last = (await list.getByRole("link").last().boundingBox())!;
  const x = first.x + first.width / 2;
  await page.mouse.move(x, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, last.y + last.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(list.getByRole("link").last()).toBeInViewport();
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(300);
  // A drag isn't a click.
  expect(new URL(page.url()).hash).toBe("");
});

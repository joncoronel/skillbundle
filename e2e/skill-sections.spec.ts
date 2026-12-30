import { expect, test } from "@playwright/test";
import {
  COLON_SKILL_PATH,
  HISTORY_SKILL_PATH,
  LONG_SKILL_PATH,
} from "./fixtures";

/** The list beside a skill's page, and the lens on it (src/components/skill-sections.tsx). */

const LENS = ".lens-lift > div";

test.beforeEach(async ({ page }) => {
  await page.goto(HISTORY_SKILL_PATH);
  // Placed once hydrated.
  await expect(page.locator(LENS)).toHaveCSS("opacity", "1");
});

test("a section's link goes to it", async ({ page }) => {
  const list = page.getByRole("navigation", { name: "On this page" });
  await list.getByRole("link", { name: "Installs" }).click();
  await expect(page).toHaveURL(/#stats$/);
  await expect(page.locator("#stats")).toBeInViewport();
  await expect(list.getByRole("link", { name: "Installs" })).toHaveAttribute(
    "aria-current",
    "location",
  );
});

test("the keyboard's focus shows on a link under the lens", async ({
  page,
}) => {
  const link = page
    .getByRole("navigation", { name: "On this page" })
    .getByRole("link")
    .first();
  // The lens is over it, with a copy of its words.
  const copy = page.locator(LENS).locator("> div").first();
  await expect(copy).toHaveCSS("outline-style", "none");
  await page
    .getByRole("complementary", { name: "Install" })
    .getByRole("button", { name: "Compare" })
    .focus();
  for (let i = 0; i < 10; i++) {
    if (await link.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(link).toBeFocused();
  await expect(copy).toHaveCSS("outline-style", "solid");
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

test("the install command is one line, and pointing at it shows the end", async ({
  page,
}) => {
  const line = page
    .getByRole("complementary", { name: "Install" })
    .locator("[data-slot=scroll-area-viewport]");
  const box = await line.boundingBox();
  expect(box!.height).toBeLessThan(60);
  const hidden = () =>
    line.evaluate((el) => el.scrollWidth - el.clientWidth - el.scrollLeft);
  expect(await hidden()).toBeGreaterThan(20);
  await line.hover();
  await expect.poll(hidden).toBeLessThanOrEqual(1);
  await page.mouse.move(0, 0);
  await expect.poll(() => line.evaluate((el) => el.scrollLeft)).toBe(0);

  // With all of its words in view and only the space after them cut off, it stays put.
  await line.evaluate((el) => {
    const box = el.closest<HTMLElement>("[data-slot=scroll-area]")!;
    box.style.flex = "none";
    box.style.width = `${el.scrollWidth - 12}px`;
  });
  expect(await hidden()).toBe(12);
  await line.hover({ position: { x: 20, y: 20 } });
  await page.waitForTimeout(400);
  expect(await line.evaluate((el) => el.scrollLeft)).toBe(0);
});

test("the install card doesn't move when the page starts to scroll", async ({
  page,
}) => {
  const card = page
    .getByRole("complementary", { name: "Install" })
    .locator(":scope > div");
  const start = await card.boundingBox();
  await page.evaluate(() => scrollTo({ top: 200, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(200);
  expect((await card.boundingBox())!.y).toBe(start!.y);
});

test("the file's bar stays, and a heading lands under it", async ({ page }) => {
  const bar = page.locator("[data-file-bar]");
  const jump = page.getByRole("button", { name: "Jump to" });
  await jump.click();
  const menu = page.getByRole("menu");
  // Not the colour of the sheet it opens over.
  const colour = (el: Element) => getComputedStyle(el).backgroundColor;
  await page.emulateMedia({ colorScheme: "dark" });
  await expect
    .poll(async () => await menu.evaluate(colour))
    .not.toBe(await page.locator("#file").evaluate(colour));

  await menu.getByRole("menuitem").last().click();
  await expect(menu).toHaveCount(0);
  await expect(bar).toBeInViewport({ ratio: 1 });
  const last = page.locator("#file :is(h2, h3, h4, h5, h6)").last();
  await expect(last).toBeInViewport({ ratio: 1 });
  const below = (await bar.boundingBox())!;
  expect((await last.boundingBox())!.y).toBeGreaterThanOrEqual(
    below.y + below.height,
  );
});

test("a long description is cut short until it's opened", async ({ page }) => {
  await page.goto(LONG_SKILL_PATH, { waitUntil: "networkidle" });
  const text = page.getByText("This is the end.");
  const height = async () => (await text.boundingBox())!.height;
  const short = await height();
  await page.getByRole("button", { name: "Read more" }).click();
  await expect(page.getByRole("button", { name: "Show less" })).toBeFocused();
  expect(await height()).toBeGreaterThan(short * 1.5);
  await page.getByRole("button", { name: "Show less" }).click();
  expect(await height()).toBe(short);
});

test("a skill with a colon in its name has its page, and can be compared", async ({
  page,
}) => {
  await page.goto("/acme/colons");
  await page.waitForLoadState("networkidle");
  await page
    .getByRole("main")
    .getByRole("link", { name: "react:components" })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`${COLON_SKILL_PATH}$`));
  await expect(
    page.getByRole("heading", { level: 1, name: "react:components" }),
  ).toBeVisible();

  expect((await page.goto(COLON_SKILL_PATH))?.status()).toBe(200);
  await expect(
    page
      .getByText("npx skills add acme/colons --skill react:components")
      .first(),
  ).toBeAttached();

  await page.goto("/compare?skills=acme/colons:react:components");
  await expect(
    page.getByRole("main").getByRole("link", { name: "react:components" }),
  ).toBeVisible();
});

test("a chart whose file doesn't come leaves the rest of the page", async ({
  page,
}) => {
  await page.route(/\/assets\/(install-chart|charts)-/, (route) =>
    route.abort(),
  );
  await page.reload();
  await expect(page.locator("#stats")).toContainText("The chart didn’t load");
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.locator("#similar")).toBeVisible();
});

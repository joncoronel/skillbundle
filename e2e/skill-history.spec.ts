import { expect, test, type Locator, type Page } from "@playwright/test";
import { HISTORY_SKILL_PATH } from "./fixtures";

/**
 * The changes on a skill's file: a switch from the file to a list of its edits, each
 * opening to what it changed.
 *
 * The seeded skill has three versions (e2e/seed.mjs): 1.0.0, 1.1.0 which adds "Check the
 * contrast first.", and 2.0.0 which adds "Then check the spacing.". So these can tell
 * which way round a diff is, which would look normal and be wrong the other way.
 */

/** What only a diff needs: its viewer, and the versions' files. */
const DIFF_REQUEST = /\/api\/skill-file\/|\/assets\/skill-history-diff-/;

/** The lines an edit's diff marks as added. It draws in a shadow root, a moment after it
 *  mounts. */
const addedLines = (edit: Locator) =>
  edit.evaluate((row) => {
    const host = [...row.querySelectorAll("*")].find((n) => n.shadowRoot);
    return [
      ...(host?.shadowRoot?.querySelectorAll(
        "[data-line-type='change-addition'], [data-line-type='addition']",
      ) ?? []),
    ]
      .map((line) => line.textContent?.trim())
      .join("\n");
  });

const edits = (page: Page) =>
  page.locator("#file li").filter({ hasText: /20\d\d/ });
/** The file itself, as against its changes. */
const text = (page: Page) => page.locator("#file .prose");

test.describe("a skill's changes", () => {
  test("are fetched when they're asked for, and the file comes back", async ({
    page,
  }) => {
    const asked: string[] = [];
    page.on("request", (r) => {
      if (DIFF_REQUEST.test(r.url())) asked.push(r.url());
    });
    await page.goto(HISTORY_SKILL_PATH, { waitUntil: "networkidle" });
    await expect(text(page)).toBeVisible();
    expect(asked).toEqual([]);

    await page.getByRole("button", { name: "2 changes" }).click();
    await expect(text(page)).toBeHidden();
    await expect(edits(page)).toHaveCount(3);
    await page.getByRole("button", { name: "The skill file" }).click();
    await expect(text(page)).toBeVisible();
  });

  test("open to what each one added, the newest already open", async ({
    page,
  }) => {
    await page.goto(HISTORY_SKILL_PATH, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "2 changes" }).click();
    const [newest, middle, oldest] = [0, 1, 2].map((i) => edits(page).nth(i));
    await expect(newest).toContainText("Version 2.0.0");
    await expect(newest).toContainText(/\d lines? added/);
    await expect.poll(() => addedLines(newest)).toContain("check the spacing");
    expect(await addedLines(newest)).not.toContain("Check the contrast");

    await middle.getByRole("button").click();
    await expect.poll(() => addedLines(middle)).toContain("Check the contrast");
    expect(await addedLines(middle)).not.toContain("check the spacing");

    // Closing folds it away, and doesn't empty it first.
    await middle.getByRole("button").click();
    await expect(middle.getByRole("button")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(await addedLines(middle)).toContain("Check the contrast");

    await expect(oldest).toContainText("First time we saw it");
    await expect(oldest.getByRole("button")).toHaveCount(0);
  });

  test("are marked on the installs chart, and a mark opens its change", async ({
    page,
  }) => {
    await page.goto(HISTORY_SKILL_PATH, { waitUntil: "networkidle" });
    await page.locator("#stats").scrollIntoViewIfNeeded();
    // Two edits. The first copy we saw isn't one.
    const marks = page.getByRole("button", { name: /^The file changed on/ });
    await expect(marks).toHaveCount(2);
    await marks.first().hover();
    await expect(page.locator("#stats")).toContainText(
      "click to see what changed",
    );

    await marks.first().click();
    const middle = edits(page).nth(1);
    await expect(middle).toContainText("Version 1.1.0");
    await expect(middle).toBeInViewport();
    await expect(middle.getByRole("button")).toBeFocused();
    await expect.poll(() => addedLines(middle)).toContain("Check the contrast");
    // Only that one, or the one above would load and push it away.
    await expect(edits(page).nth(0).getByRole("button")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  test("hold one height until the comparison is there", async ({ page }) => {
    await page.route(DIFF_REQUEST, async (route) => {
      await new Promise((done) => setTimeout(done, 400));
      await route.continue();
    });
    await page.goto(HISTORY_SKILL_PATH, { waitUntil: "networkidle" });
    // Every height the list has until lines are drawn.
    await page.evaluate(() => {
      const heights = new Set<number>();
      Object.assign(window, { heights });
      const look = () => {
        const list = document.querySelector("#file ul:has([data-version])");
        const isDrawn = [...(list?.querySelectorAll("*") ?? [])].some((n) =>
          n.shadowRoot?.querySelector("[data-line-type]"),
        );
        if (list) heights.add(Math.round(list.getBoundingClientRect().height));
        if (!isDrawn) requestAnimationFrame(look);
      };
      look();
    });
    await page.getByRole("button", { name: "2 changes" }).click();
    await expect
      .poll(() => addedLines(edits(page).nth(0)))
      .toContain("check the spacing");
    expect(
      await page.evaluate(
        () => (window as unknown as { heights: Set<number> }).heights.size,
      ),
    ).toBe(1);
  });

  test("open from the old tab's address", async ({ page }) => {
    await page.goto(`${HISTORY_SKILL_PATH}#history`);
    await expect(edits(page)).toHaveCount(3);
  });
});

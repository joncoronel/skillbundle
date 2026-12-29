import { expect, test, type Page } from "@playwright/test";
import { HISTORY_SKILL_PATH } from "./fixtures";

/**
 * The Changes part of a skill's page: a strip of versions with one diff under it.
 *
 * The seeded skill has three (e2e/seed.mjs): 1.0.0, 1.1.0 which adds "Check the contrast
 * first.", and 2.0.0 which adds "Then check the spacing.". So these can tell which way
 * round a diff is, which would look normal and be wrong the other way.
 */

/** What only a diff needs: its viewer, and the versions' files. */
const DIFF_REQUEST = /\/api\/skill-file\/|\/assets\/skill-history-diff-/;

/** The lines the diff marks as added. It draws in a shadow root, a moment after it
 *  mounts. */
const addedLines = (page: Page) =>
  page.locator("#history").evaluate((section) => {
    const host = [...section.querySelectorAll("*")].find((n) => n.shadowRoot);
    return [
      ...(host?.shadowRoot?.querySelectorAll(
        "[data-line-type='change-addition'], [data-line-type='addition']",
      ) ?? []),
    ]
      .map((line) => line.textContent?.trim())
      .join("\n");
  });

test.describe("skill changes", () => {
  test("fetch nothing until a diff is asked for", async ({ page }) => {
    const asked: string[] = [];
    page.on("request", (r) => {
      if (DIFF_REQUEST.test(r.url())) asked.push(r.url());
    });
    await page.goto(HISTORY_SKILL_PATH, { waitUntil: "networkidle" });
    const history = page.locator("#history");
    await history.getByRole("button", { name: "Older version" }).click();
    await expect(history).toContainText("Version 1.1.0");
    expect(asked).toEqual([]);
  });

  test("show what each version added, newest first", async ({ page }) => {
    await page.goto(HISTORY_SKILL_PATH, { waitUntil: "networkidle" });
    const history = page.locator("#history");
    const older = history.getByRole("button", { name: "Older version" });
    await expect(
      history.getByRole("button", { name: "Newer version" }),
    ).toBeDisabled();

    await history.getByRole("button", { name: "Show what changed" }).click();
    await expect.poll(() => addedLines(page)).toContain("check the spacing");
    expect(await addedLines(page)).not.toContain("Check the contrast");

    await older.click();
    await expect.poll(() => addedLines(page)).toContain("Check the contrast");
    expect(await addedLines(page)).not.toContain("check the spacing");

    // From 1.1.0 to now is the newest edit again.
    await history.getByRole("button", { name: "Everything since" }).click();
    await expect.poll(() => addedLines(page)).toContain("check the spacing");
  });

  test("the oldest has nothing before it", async ({ page }) => {
    await page.goto(HISTORY_SKILL_PATH, { waitUntil: "networkidle" });
    const history = page.locator("#history");
    await history.getByRole("button", { name: "Show what changed" }).click();
    const older = history.getByRole("button", { name: "Older version" });
    await older.click();
    await older.click();
    await expect(older).toBeDisabled();
    await expect(history.getByText("the oldest copy we have")).toBeVisible();
  });
});

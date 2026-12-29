import { expect, test } from "@playwright/test";

test("three skills can be picked, swapped and compared", async ({ page }) => {
  await page.goto("/compare");
  const sheet = page.getByRole("dialog");
  // Once hydrated, the button opens it.
  await expect(async () => {
    await page.getByRole("button", { name: "Add skills" }).click();
    await expect(sheet).toBeVisible({ timeout: 500 });
  }).toPass();

  const choices = sheet.getByRole("button", { name: /^Compare .+ from / });
  const picked = sheet
    .getByRole("list", { name: "Picked" })
    .getByRole("button", { name: /^Remove / });
  for (const i of [0, 1, 2]) {
    await choices.nth(i).click();
    await expect(choices.nth(i)).toHaveAttribute("aria-pressed", "true");
  }
  await expect(picked).toHaveCount(3);
  // Full: the picks can come off, and nothing else goes on.
  await expect(choices.nth(3)).toBeDisabled();
  await expect(choices.nth(0)).toBeEnabled();

  await picked.first().click();
  await expect(picked).toHaveCount(2);
  await expect(choices.nth(0)).toHaveAttribute("aria-pressed", "false");
  await expect(choices.nth(3)).toBeEnabled();

  await sheet.getByRole("button", { name: "Compare 2 skills" }).click();
  await expect(sheet).toBeHidden();
  await expect(
    page.locator("main").getByRole("columnheader").getByRole("link"),
  ).toHaveCount(2);
});

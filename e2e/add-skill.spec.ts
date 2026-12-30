import { expect, test } from "@playwright/test";

/**
 * Adding a skill (src/pages/add/page.tsx). Reading a repo needs GitHub, so what happens to
 * one is tested in jobs/tests/add-skill.test.ts. These look at how the page is reached and
 * what it does with a link that can't be right.
 */

const link = "Link to the GitHub repo";

test("a link that isn't to a repo is caught before anything is sent", async ({
  page,
}) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("_serverFn"))
      sent.push(r.url());
  });
  await page.goto("/add", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("button", { name: "Find skills" }),
  ).toBeDisabled();
  await page.getByLabel(link).fill("https://example.com/a/b");
  await page.getByRole("button", { name: "Find skills" }).click();
  await expect(page.getByRole("alert").first()).toContainText("isn’t a link");
  await expect(page.getByLabel(link)).toHaveAttribute("aria-invalid", "true");
  // And the message goes once it's being fixed.
  await page.getByLabel(link).fill("github.com/owner");
  await expect(page.getByLabel(link)).not.toHaveAttribute("aria-invalid");
  expect(sent).toEqual([]);
});

test("the footer leads to it, and a link can carry the repo", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("contentinfo")
    .getByRole("link", { name: "Add a skill" })
    .click();
  await expect(page).toHaveURL(/\/add$/);
  await expect(page.locator("h1")).toHaveText("Add a skill");
  await page.goto("/add?repo=github.com/owner/repo");
  await expect(page.getByLabel(link)).toHaveValue("github.com/owner/repo");
});

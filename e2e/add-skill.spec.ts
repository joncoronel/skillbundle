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

test("the search box offers it when nothing matches", async ({ page }) => {
  test.skip(!process.env.VITE_TYPESENSE_HOST, "VITE_TYPESENSE_HOST not set");
  await page.route("**/multi_search", (route) => {
    const { searches } = route.request().postDataJSON() as {
      searches: unknown[];
    };
    return route.fulfill({
      json: {
        results: searches.map(() => ({
          found: 0,
          page: 1,
          hits: [],
          grouped_hits: [],
          facet_counts: [],
        })),
      },
    });
  });
  await page.goto("/", { waitUntil: "networkidle" });
  await page.locator("[data-search-input]:visible").fill("zzqxv");
  const option = page.getByRole("option");
  await expect(option).toHaveText(["Nothing matches. Add a skill"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/add$/);
});

test("a repo pasted in the search box can be added from there", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page
    .locator("[data-search-input]:visible")
    .fill("https://github.com/owner/repo");
  await page.getByRole("option", { name: "Add its skills" }).click();
  await expect(page.getByLabel(link)).toHaveValue("github.com/owner/repo");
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

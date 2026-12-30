import { expect, test } from "@playwright/test";

/**
 * Adding a skill (src/pages/add/page.tsx). Reading a repo needs GitHub, so what happens to
 * one is tested in jobs/tests/add-skill.test.ts. These look at how the page is reached, what
 * it does with a link that can't be right, and its steps, with made-up answers.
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

test("the header leads to it, and a link can carry the repo", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("banner")
    .getByRole("link", { name: "Add a skill" })
    .click();
  await expect(page).toHaveURL(/\/add$/);
  await expect(page.locator("h1")).toHaveText("Add a skill");
  await page.goto("/add?repo=github.com/owner/repo");
  await expect(page.getByLabel(link)).toHaveValue("github.com/owner/repo");
});

test("another repo in the address starts the page over", async ({ page }) => {
  await page.goto("/add?repo=github.com/owner/repo", {
    waitUntil: "networkidle",
  });
  await page.getByLabel(link).fill("github.com/owner/half-typed");
  await page
    .getByRole("banner")
    .locator("[data-search-input]:visible")
    .fill("https://github.com/other/repo");
  await page.getByRole("option", { name: "Add its skills" }).click();
  await expect(page.getByLabel(link)).toHaveValue("github.com/other/repo");
});

for (const isKnown of [false, true])
  test(`picking skills and sending them, from a ${isKnown ? "known" : "new"} repo`, async ({
    page,
  }) => {
    const skills = Array.from({ length: 20 }, (_, i) => ({
      skillId: `skill-${i}`,
      name: `skill-${i}`,
      description: "A made-up skill.",
      path: `skills/skill-${i}/SKILL.md`,
      state: "new",
    }));
    const answers: unknown[] = [
      {
        source: "acme/ui",
        fullName: "acme/ui",
        standing: isKnown ? "known" : "new",
        skills,
        hasMore: false,
      },
      { isKnown },
    ];
    await page.route("**/_serverFn/**", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            json: { result: { ok: true, result: answers.shift() } },
          })
        : route.continue(),
    );
    await page.goto("/add", { waitUntil: "networkidle" });
    await page.getByLabel(link).fill("github.com/acme/ui");
    await page.getByRole("button", { name: "Find skills" }).click();
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "20 skills in acme/ui",
    );
    // A long list doesn't move the page when it comes.
    expect(await page.evaluate(() => scrollY)).toBe(0);

    await page.getByText("skill-0", { exact: true }).click();
    await page.getByText("skill-19", { exact: true }).click();
    await page
      .getByRole("button", {
        name: isKnown ? "Add to Skillpeep" : "Send for review",
      })
      .click();
    const title = page.getByRole("heading", {
      name: isKnown ? "Added" : "Sent for review",
    });
    // The button pressed is gone.
    await expect(title).toBeFocused();
    const done = page.locator("[data-scene=sheet]");
    await expect(done).toContainText("2 skills");
    // Sent from the end of the list, and the answer is on screen.
    await expect(done).toBeInViewport({ ratio: 1 });
  });

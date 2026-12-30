import { expect, test, type Page } from "@playwright/test";

/**
 * The filters over the search results (src/components/search-filters.tsx): a row with a
 * panel each, and one sheet with all of them on a phone. The search engine's answers are
 * made up, so these look at what the filters say and what the address becomes.
 */

test.skip(!process.env.VITE_TYPESENSE_HOST, "VITE_TYPESENSE_HOST not set");

const COUNTS: Record<string, { value: string; count: number }[]> = {
  // By the slider's stops: 5 skills from 0 to 10 installs, 7 from 100 to 200.
  installs: [
    { value: "0", count: 5 },
    { value: "4", count: 7 },
  ],
  worstAuditStatus: [
    { value: "pass", count: 4 },
    { value: "warn", count: 2 },
    { value: "fail", count: 6 },
    { value: "unknown", count: 1 },
  ],
  tags: [
    { value: "frontend", count: 3 },
    { value: "testing", count: 9 },
  ],
  owner: [
    { value: "acme", count: 7 },
    { value: "zebra", count: 2 },
  ],
};

type Search = { facet_by?: string; group_by?: string };
const answer = ({ facet_by, group_by }: Search) => ({
  found: 12,
  page: 1,
  hits: [],
  ...(group_by && { grouped_hits: [] }),
  // "tags", or "installs(0:[0, 10], …)".
  facet_counts: Object.entries(COUNTS)
    .filter(([name]) => facet_by?.startsWith(name))
    .map(([field_name, counts]) => ({ field_name, counts })),
});

async function open(page: Page, search: string) {
  // One search is asked for in the address, several at once in the body.
  await page.route("**/documents/search?*", (route) =>
    route.fulfill({
      json: answer(
        Object.fromEntries(new URL(route.request().url()).searchParams),
      ),
    }),
  );
  await page.route("**/multi_search", (route) => {
    const { searches } = route.request().postDataJSON() as {
      searches: Search[];
    };
    return route.fulfill({ json: { results: searches.map(answer) } });
  });
  await page.goto(`/?q=react${search}`);
  await page.waitForLoadState("networkidle");
}

const filter = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });

test("a filter that's on says so, and comes off by itself", async ({
  page,
}) => {
  await open(page, "");
  await filter(page, "Category").click();
  const choices = page.getByRole("checkbox");
  // The most matches first, and nothing to pick where there are none.
  await expect(choices.first()).toHaveAccessibleName(/^Testing & QA/);
  await expect(
    page.getByRole("checkbox", { name: /^Security/ }),
  ).toBeDisabled();
  await page.getByText("Frontend", { exact: true }).click();
  await expect(page).toHaveURL(/[?&]cat=frontend/);
  await page.keyboard.press("Escape");
  await expect(filter(page, "Category: Frontend")).toBeFocused();

  await filter(page, "Official").click();
  await expect(page).toHaveURL(/official=true/);
  await filter(page, "Remove the category filter").click();
  await expect(page).not.toHaveURL(/cat=/);
  await expect(page).toHaveURL(/official=true/);
  await expect(filter(page, "Category")).toBeFocused();
});

test("a filter opens with its choices already there", async ({ page }) => {
  await open(page, "");
  // From here on nothing answers, so what shows was there before.
  await page.route("**/documents/search?*", () => {});
  await page.route("**/multi_search", () => {});
  for (const [name, text] of [
    ["Category", "Testing & QA"],
    ["Publisher", "acme"],
    ["Security", "4 skills"],
    ["Installs", "12 skills"],
  ]) {
    await filter(page, name).click();
    await expect(page.getByRole("dialog", { name })).toContainText(text);
    await page.keyboard.press("Escape");
  }
});

test("publishers start with the ones that match most", async ({ page }) => {
  await open(page, "");
  await filter(page, "Publisher").click();
  await expect(page.getByLabel("Find a publisher")).toBeFocused();
  await expect(page.getByRole("checkbox").first()).toHaveAccessibleName(
    /^acme/,
  );
  // No taller than the two there are.
  const panel = page.getByRole("dialog", { name: "Publisher" });
  await expect
    .poll(async () => (await panel.boundingBox())!.height)
    .toBeLessThan(180);
  await page.getByText("acme", { exact: true }).click();
  await expect(page).toHaveURL(/pub=acme/);
});

test("installs are a range, with how many skills are in it", async ({
  page,
}) => {
  await open(page, "");
  await filter(page, "Installs").click();
  const panel = page.getByRole("dialog", { name: "Installs" });
  await expect(panel).toContainText("12 skills");
  await panel.getByLabel("At least").press("ArrowRight");
  await expect(panel).toContainText("10+ installs");
  await expect(panel).toContainText("7 skills");
  await panel.getByLabel("Fewer than").press("ArrowLeft");
  await expect(page).toHaveURL(/min=10&max=1000000$/);
  await expect(panel.getByLabel("Fewer than")).toHaveAttribute(
    "aria-valuetext",
    "1,000,000 installs",
  );
  await panel.getByRole("button", { name: "Any" }).click();
  await expect(page).toHaveURL(/\?q=react$/);
});

test("security is any of the verdicts the skills wear", async ({ page }) => {
  // A link from when this was one choice of two.
  await open(page, "&audit=nofail");
  await filter(page, "Security: All but failed").click();
  const verdicts = page.getByRole("group", { name: "Security" });
  await expect(verdicts.getByText("Failed", { exact: true })).toBeVisible();
  await expect(
    verdicts.getByRole("checkbox", { name: /^Failed/ }),
  ).not.toBeChecked();
  await verdicts.getByText("Not audited", { exact: true }).click();
  await expect(page).toHaveURL(/audit=pass,warn$/);

  // With all of them ticked nothing is left out, so the filter is off.
  await verdicts.getByText("Not audited", { exact: true }).click();
  await verdicts.getByText("Failed", { exact: true }).click();
  await expect(page).toHaveURL(/\?q=react$/);
});

test("one filter can hold two settings, and clears both", async ({ page }) => {
  await open(page, "&min=1000&broken=true");
  await expect(
    filter(page, "Installs: 1k+ installs, Installable"),
  ).toBeVisible();
  await filter(page, "Remove the installs filter").click();
  await expect(page).toHaveURL(/\?q=react$/);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 760 } });

  test("everything is in one sheet, with nothing in it to open", async ({
    page,
  }) => {
    await open(page, "");
    await filter(page, "Sort and filter").click();
    const sheet = page.getByRole("dialog");
    // Once it has slid up. A click on something still moving is tried again after a
    // scroll, and scrolling the sheet itself is how it's swiped away.
    let top = NaN;
    await expect
      .poll(async () => {
        const last = top;
        top = (await sheet.boundingBox())?.y ?? NaN;
        return top === last;
      })
      .toBe(true);
    for (const name of ["Category", "Publisher"])
      await expect(sheet.getByRole("group", { name })).toBeVisible();
    await sheet.getByText("Best match", { exact: true }).click();
    await expect(page).toHaveURL(/sort=relevance/);
    await sheet.getByLabel("At least").press("ArrowRight");
    await expect(page).toHaveURL(/min=10(&|$)/);
    await sheet.getByRole("button", { name: "Show 12 skills" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(filter(page, "1 filter")).toBeVisible();
  });
});

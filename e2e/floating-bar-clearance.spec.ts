import { expect, test, type Page } from "@playwright/test";

/**
 * The site footer's last row scrolls clear of an open floating bottom bar, and
 * the footer carries no bar clearance when no bar is open.
 *
 * The footer grows its bottom pad from a CSS match,
 * `body:has([data-floating-bar][data-open])` (src/components/site-footer.tsx). That
 * works only while `data-floating-bar`, passed to SheetContent, lands on the
 * same element Base UI marks `data-open`. Two things can break it without an
 * error, a type error or a lint warning: a `shadcn add` update to the vendored
 * `src/components/ui/cubby-ui/sheet.tsx` that stops forwarding props to the popup,
 * and a Tailwind change in how the arbitrary `[body:has(...)_&]` variant is
 * parsed. Either way the legal links go back under the bar.
 *
 * What this cannot catch: a NEW floating bar that never opts in. That rule
 * lives in DESIGN.md §4.
 *
 * The home SelectionBar stands in for every marked bar. `/compare` is the page because it is short and is a browse route, so
 * the bar shows there. Both viewports, because the bar is a flush drawer below
 * `sm` and a floating pill above it.
 */

/** The lowest line of the footer on both layouts (stacked below `sm`). */
const lastFooterLine = (page: Page) =>
  page.getByRole("contentinfo").getByRole("link", { name: "skills.sh" });

async function gapBelowFooter(page: Page) {
  return page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const footer = document.querySelector("footer")!;
    const link = [...footer.querySelectorAll("a")].find(
      (a) => a.textContent === "skills.sh",
    )!;
    return (
      document.documentElement.scrollHeight -
      (link.getBoundingClientRect().bottom + window.scrollY)
    );
  });
}

const VIEWPORTS = [
  ["desktop", { width: 1280, height: 720 }],
  ["mobile", { width: 390, height: 844 }],
] as const;

for (const [name, viewport] of VIEWPORTS) {
  test.describe(`floating bar clearance (${name})`, () => {
    test.use({ viewport });

    test("footer clears an open selection bar, and reserves nothing without one", async ({
      page,
    }) => {
      // Found by what the user sees, not by `data-floating-bar`: a bar that
      // lost the marker must fail on the geometry below ("the footer is
      // covered"), not on "bar not found".
      const bar = page
        .getByRole("dialog")
        .filter({ has: page.getByRole("button", { name: "Copy install" }) });

      await page.goto("/compare");
      await page.waitForLoadState("networkidle");
      await expect(bar).toHaveCount(0);
      const gapWithoutBar = await gapBelowFooter(page);

      // Add a skill on the home page. Inside `toPass` because a click that lands
      // before hydration is dropped, and only while it isn't added, so trying again
      // can't take it back out.
      await page.goto("/");
      await page.waitForLoadState("networkidle");
      const firstRow = page
        .getByRole("main")
        .getByRole("button", { name: /^Add / })
        .first();
      await expect(async () => {
        if ((await firstRow.getAttribute("aria-pressed")) !== "true")
          await firstRow.click();
        await expect(firstRow).toHaveAttribute("aria-pressed", "true");
      }).toPass();
      await expect(bar).toBeVisible();

      // The selection persists, so the bar reopens on /compare.
      await page.goto("/compare");
      await expect(bar).toBeVisible();

      // Re-scroll on every attempt: the pad eases in over 400ms, and a scroll
      // taken mid-transition stops short of the final bottom.
      await expect(async () => {
        const gap = await gapBelowFooter(page);
        const line = await lastFooterLine(page).boundingBox();
        const barBox = await bar.boundingBox();
        expect(line && barBox).toBeTruthy();
        expect(line!.y + line!.height).toBeLessThanOrEqual(barBox!.y);
        expect(gap).toBeGreaterThan(gapWithoutBar);
      }).toPass({ timeout: 5_000 });
    });
  });
}

/** Sized to its content, the pill jumped wider the moment its list opened. */
test("the selection bar keeps its width when its list opens", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "skillbundle:selection",
      JSON.stringify([
        {
          source: "a-publisher-with-a-long-name/and-a-long-repository-name",
          skillId: "long",
          name: "a-skill-with-a-very-long-name-indeed",
        },
      ]),
    ),
  );
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "skill in your list" });
  const bar = page.getByRole("dialog").filter({ has: toggle });
  await expect(toggle).toBeVisible();
  const closed = await bar.boundingBox();

  await toggle.click();
  await expect(page.getByRole("button", { name: "Clear all" })).toBeVisible();
  const open = await bar.boundingBox();
  expect(open!.width).toBe(closed!.width);
  expect(open!.x).toBe(closed!.x);
});

/**
 * On Android, cubby-ui's Sheet takes the back button through a `CloseWatcher`. Right for
 * a sheet over the page, wrong for the bar: it never closes, so back would do nothing.
 * `src/components/ui/cubby-ui/sheet.tsx` has a local fix that a `shadcn add` can undo.
 */
test.describe("Android back button", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36",
  });

  test("the selection bar leaves it alone, a sheet over the page takes it", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const counter = window as unknown as { openWatchers: number };
      counter.openWatchers = 0;
      class CountingWatcher extends EventTarget {
        constructor() {
          super();
          counter.openWatchers++;
        }
        destroy() {
          counter.openWatchers--;
        }
      }
      Object.assign(window, { CloseWatcher: CountingWatcher });
    });
    const openWatchers = () =>
      page.evaluate(
        () => (window as unknown as { openWatchers: number }).openWatchers,
      );

    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const firstRow = page
      .getByRole("main")
      .getByRole("button", { name: /^Add / })
      .first();
    await expect(async () => {
      if ((await firstRow.getAttribute("aria-pressed")) !== "true")
        await firstRow.click();
      await expect(firstRow).toHaveAttribute("aria-pressed", "true");
    }).toPass();
    await expect(
      page.getByRole("button", { name: "Copy install" }),
    ).toBeVisible();
    expect(await openWatchers()).toBe(0);

    // The control: without it, a count of 0 could mean the stand-in is never used.
    await page.goto("/compare");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Add skills" }).click();
    await expect.poll(openWatchers).toBe(1);
  });
});

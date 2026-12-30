import { expect, test } from "@playwright/test";
import { HISTORY_SKILL_PATH } from "./fixtures";

// The library's own cursor stayed put while the pointer moved quickly from side to side.
test("the chart's line stays under a fast pointer", async ({ page }) => {
  await page.goto(HISTORY_SKILL_PATH);
  const chart = page.locator("#stats svg.ts-chart");
  await chart.scrollIntoViewIfNeeded();
  const line = page.locator("#stats .chart-glide-cursor line");
  // Once hydrated, the first move shows it.
  await expect(async () => {
    await chart.hover();
    await expect(page.locator("#stats .chart-glide")).toHaveAttribute(
      "data-gliding",
      "",
      { timeout: 200 },
    );
  }).toPass();

  const box = (await chart.boundingBox())!;
  const middle = box.x + box.width / 2;
  for (let i = 0; i < 20; i++) {
    const x = middle + (i % 2 ? 1 : -1) * (40 + i * 4);
    await page.mouse.move(x, box.y + box.height / 2);
    const at = await line.evaluate((el) => el.getBoundingClientRect().left);
    expect(Math.abs(at - x)).toBeLessThan(1.5);
  }
});

import { expect, test } from "@playwright/test";
import { GITHUB_ORG_PATH } from "./fixtures";

/**
 * The public site has no accounts (removed Dec 2026).
 *
 * An old address must not fall through to `/$org`, which would look for a GitHub org
 * named "pricing". And the one private page has to stay closed: these tests run where
 * no Access application guards it, so the Worker's own check is all there is.
 */

test("/dev is closed without Cloudflare's sign-in", async ({
  page,
  request,
}) => {
  await page.goto("/dev");
  await expect(page.locator("h1")).toContainText("Nothing to see here");
  for (const [method, action] of [
    ["GET", "overview"],
    ["POST", "decide"],
    ["POST", "decide-request"],
    ["POST", "sync"],
    ["GET", "anything-else"],
  ]) {
    const response = await request.fetch(`/dev/api/${action}`, {
      method,
      headers: { "cf-access-jwt-assertion": "a.made.up" },
    });
    expect(response.status(), action).toBe(403);
    expect(await response.json()).toEqual({ error: "Not an admin" });
  }
});

test.describe("old addresses", () => {
  for (const path of [
    "/pricing",
    "/dashboard",
    "/settings",
    "/sign-in?redirect_url=%2Fdashboard",
    "/sign-up/sso-callback",
    "/bundle/abc123",
  ]) {
    test(`${path} redirects home`, async ({ request }) => {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status()).toBe(301);
      expect(
        new URL(response.headers().location, response.url()).pathname,
      ).toBe("/");
    });
  }

  test("a real org or repo is not caught by them", async ({ request }) => {
    // `/add/<repo>` belongs to a GitHub org that could exist.
    for (const path of [GITHUB_ORG_PATH, "/add/some-repo"]) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).not.toBe(301);
    }
  });
});

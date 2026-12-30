import { expect, test, type APIRequestContext } from "@playwright/test";

/**
 * Pages search engines may list (src/lib/search-engines.ts): the ones that are, or hold,
 * a skill with 5,000 installs. The installs are in e2e/seed.mjs.
 */
async function isHidden(request: APIRequestContext, path: string) {
  const response = await request.get(path);
  expect(response.status(), path).toBe(200);
  return /<meta name="robots" content="noindex/.test(await response.text());
}

test("rarely installed skills, and pages with nothing else, are hidden", async ({
  request,
}) => {
  for (const path of [
    "/example/many/skill-1",
    "/example/many",
    "/example",
    "/acme/old-name/copied",
    "/acme/old-name",
  ]) {
    expect(await isHidden(request, path), path).toBe(true);
  }
});

test("popular skills and the pages above them are not", async ({ request }) => {
  for (const path of [
    "/",
    "/vercel-labs/skills/find-skills",
    "/vercel-labs/skills",
    "/site/open.feishu.cn",
    // One repo above the line is enough for its publisher.
    "/acme/new-name",
    "/acme",
  ]) {
    expect(await isHidden(request, path), path).toBe(false);
  }
});

test("nothing in the sitemap is hidden", async ({ request }) => {
  const index = await (await request.get("/sitemap.xml")).text();
  const files = locations(index);
  const pages = (
    await Promise.all(
      files.map(async (file) =>
        locations(await (await request.get(file)).text()),
      ),
    )
  )
    .flat()
    // The category pages need the search index, which isn't always set up here.
    .filter((path) => !path.startsWith("/skills/"));
  expect(pages).toContain("/vercel-labs/skills/find-skills");
  for (const path of pages) {
    expect(await isHidden(request, path), path).toBe(false);
  }
});

function locations(xml: string) {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    ([, url]) => new URL(url).pathname,
  );
}

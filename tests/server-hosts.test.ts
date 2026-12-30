import { expect, test, vi } from "vitest";

vi.mock("@tanstack/react-start/server-entry", () => ({
  default: { fetch: async () => new Response("page") },
}));

import server from "../src/server";

const HOSTS = ["skillbundle.dev", "skillpeep.dev", "preview.skillbundle.dev"];

/**
 * Every domain the Worker answers on shares one cache, so whatever a page says on one of
 * them is served on all. A header that depends on the host reaches the wrong one.
 */
test.each(["/", "/official", "/pricing", "/owner/repo/skill/history"])(
  "%s answers the same on every host",
  async (path) => {
    const answers = await Promise.all(
      HOSTS.map(async (host) => {
        const response = await server.fetch(
          new Request(`https://${host}${path}`),
          {},
          {},
        );
        return [response.status, Object.fromEntries(response.headers)];
      }),
    );
    for (const answer of answers) expect(answer).toEqual(answers[0]);
  },
);

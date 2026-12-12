import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SERVER_FN_PATH } from "../src/lib/server-fn-path";

describe("SERVER_FN_PATH", () => {
  it("matches serverFns.base in vite.config.mts", () => {
    const config = readFileSync(
      new URL("../vite.config.mts", import.meta.url),
      "utf8",
    );
    const base = /serverFns:\s*\{\s*base:\s*"([^"]+)"/.exec(config)?.[1];
    expect(base).toBeDefined();
    expect(`${base}/`).toBe(SERVER_FN_PATH);
  });
});

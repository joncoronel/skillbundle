/**
 * The admin check on Convex (`devStats.isAdmin` / `assertAdmin`), which still guards its
 * admin functions until `convex/` is deleted. It reads the email from the caller's token
 * and requires `emailVerified`. /dev itself: admin-gate.test.ts.
 */
import { beforeAll, describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { makeTest } from "./_setup";

const ADMIN = "admin@example.com";

beforeAll(() => {
  // devStats.ts parses ADMIN_EMAILS when the module first loads, which
  // convex-test does lazily on the first function call in this file.
  process.env.ADMIN_EMAILS = ADMIN;
});

describe("isAdmin", () => {
  test("a listed email counts only when the token says it is verified", async () => {
    const t = makeTest();
    const as = (claims: Record<string, unknown>) =>
      t.withIdentity({ subject: "user_admin", email: ADMIN, ...claims });

    expect(await as({ emailVerified: true }).query(api.devStats.isAdmin)).toBe(
      true,
    );
    expect(await as({ emailVerified: false }).query(api.devStats.isAdmin)).toBe(
      false,
    );
    expect(await as({}).query(api.devStats.isAdmin)).toBe(false);
  });

  test("an unlisted verified email is not an admin", async () => {
    const t = makeTest();
    const result = await t
      .withIdentity({
        subject: "user_other",
        email: "other@example.com",
        emailVerified: true,
      })
      .query(api.devStats.isAdmin);
    expect(result).toBe(false);
  });
});

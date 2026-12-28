import { expect, test } from "vitest";
import { EXPIRY_MARGIN_MS, isTokenUsable } from "../shared/relayToken";

const HOUR = 60 * 60 * 1000;

test("isTokenUsable holds the margin, so a token expiring mid-action is refused", () => {
  const now = Date.now();

  expect(isTokenUsable(null, now)).toBe(false);
  expect(isTokenUsable({ expiresAt: now + 2 * HOUR }, now)).toBe(true);
  // Inside the margin: still unexpired, but an action running for minutes
  // could outlive it, so it must not be handed out.
  expect(isTokenUsable({ expiresAt: now + EXPIRY_MARGIN_MS - 1 }, now)).toBe(
    false,
  );
  expect(isTokenUsable({ expiresAt: now + EXPIRY_MARGIN_MS + 1 }, now)).toBe(
    true,
  );
  expect(isTokenUsable({ expiresAt: now - 1 }, now)).toBe(false);
});

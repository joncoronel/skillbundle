import { describe, expect, test } from "vitest";
import {
  isBlockedSource,
  OTHER_REPOS,
  UNSUITABLE_REPOS,
} from "../shared/blockedSources";
import {
  LEADERBOARD_COUP_REPOS,
  SAME_DAY_COPY_REPOS,
} from "../shared/blockedRepos";

const REPO = "glade2059/godot-gdscript-kit";
const SITE = "vercel-react-kit.surge.sh";
const GOOD = "github/spec-kit";

describe("isBlockedSource", () => {
  test("blocks listed repos in any case, and surge.sh with its subdomains", () => {
    for (const s of [REPO, REPO.toUpperCase(), SITE, "surge.sh"]) {
      expect(isBlockedSource(s), s).toBe(true);
    }
  });

  test("leaves lookalikes alone", () => {
    for (const s of [
      GOOD,
      "glade2059/other",
      "notsurge.sh",
      "surge.sh.example.com",
      "someone/surge.sh",
    ]) {
      expect(isBlockedSource(s), s).toBe(false);
    }
  });

  test("every listed repo is a lowercase owner/repo, or it would never match", () => {
    for (const r of [
      ...LEADERBOARD_COUP_REPOS,
      ...SAME_DAY_COPY_REPOS,
      ...OTHER_REPOS,
      ...UNSUITABLE_REPOS,
    ]) {
      expect(isBlockedSource(r), r).toBe(true);
      expect(r).toMatch(/^[a-z0-9-]+\/[a-z0-9._-]+$/);
    }
  });
});

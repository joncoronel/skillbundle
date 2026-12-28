/**
 * Holds back new sources that look fake: ones that show up already popular, and
 * groups of small ones run by the same person.
 *
 * A real new publisher starts small: we sync daily, so its first appearance
 * catches it with a handful of installs. A source we have never seen whose
 * skill already has hundreds is unusual, and it is what the Dec 2026 campaign
 * looked like (blockedSources.ts). Measured on production over the eight
 * weeks to Dec 22 2026: 500+ installs on first sight describes all 521 campaign
 * sources and 54 of 1,457 legitimate ones, about one a day.
 *
 * The second rule is for many small fakes. Every small new GitHub source waits
 * until jobs/src/check-accounts.ts, right after the leaderboard walk, has asked GitHub
 * when its account was created. When SAME_DAY_ACCOUNTS of them share a day, all that are
 * still waiting are held, and only an admin can let them in. The rest are listed by the next sync, a day
 * later than before. On Dec 26 2026 one operator got 57 repos in with about 90
 * installs each, from 57 accounts created on Mar 11. Among 822 real publishers
 * first seen over six weeks, no more than 3 ever shared a day within a month. An
 * account GitHub no longer has is held too: all 488 in the Dec 2026 campaign are
 * gone, and 5 of those 822.
 *
 * No content is read. The cost is one small row per new source and two GitHub
 * lookups, about 20 sources a day.
 *
 * What it does not catch: a source that starts under the line and is inflated
 * later, an established repo that turns malicious, fakes whose accounts were
 * created on different days, or many small repos from one account.
 *
 * A repo we already list that gets renamed also looks like this, because
 * skills.sh carries the installs over to the new name: 39 of those 54. So
 * check-accounts.ts also asks GitHub for the repo's id, which a
 * rename doesn't change, and lets it in if we already list that repo.
 *
 * A held source is not in the catalog at all. Otherwise it is let in when an
 * admin approves it on /dev, or by itself after HOLD_MS if skills.sh still lists it,
 * by which time a campaign has usually been reported and removed upstream.
 */

export const HOLD_MIN_INSTALLS = 500;
export const HOLD_DAYS = 14;
const DAY_MS = 86_400_000;
export const HOLD_MS = HOLD_DAYS * DAY_MS;

/** Accounts created on one day, among sources first seen within SAME_DAY_WINDOW_MS. */
export const SAME_DAY_ACCOUNTS = 5;
export const SAME_DAY_WINDOW_MS = 30 * DAY_MS;

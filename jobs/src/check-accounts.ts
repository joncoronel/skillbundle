import { isBlockedSource } from "../../convex/lib/blockedSources";
import {
  fetchAccountCreated,
  resolveRepoIdentity,
} from "../../convex/lib/github";
import { isGitHubSource, isSameSource } from "../../convex/lib/source";
import {
  HOLD_MS,
  SAME_DAY_ACCOUNTS,
  SAME_DAY_WINDOW_MS,
} from "../../convex/lib/sourceHold";

/** Sources looked up a run. A normal day has about 20. */
const ACCOUNT_CHECKS = 2000;
const CONCURRENCY = 5;

type Account = {
  source: string;
  /** Null when GitHub has no such account. */
  created: string | null;
  repoId: number | null;
};
export type AccountCheck = {
  checked: number;
  /** Accounts GitHub gave no answer for. The next run asks again. */
  unanswered: number;
  /** Sources held because their accounts were created on the same day. */
  batched: number;
  approved: number;
};

/**
 * Looks up the GitHub account and repo id behind each new source, then decides
 * them together. The port of Convex's `checkAccounts` and `settleAccounts`; why
 * the rule exists is in convex/lib/sourceHold.ts.
 */
export async function checkAccounts(
  db: D1Database,
  now: number,
): Promise<AccountCheck> {
  // Popular holds too, so they count towards a batch.
  const { results: rows } = await db
    .prepare(
      `SELECT source FROM held_sources
       WHERE status IN ('unchecked', 'held') AND held_at > ?1
         AND account_created IS NULL AND account_gone = 0
       ORDER BY held_at LIMIT ?2`,
    )
    .bind(now - HOLD_MS, ACCOUNT_CHECKS)
    .all<{ source: string }>();
  const { accounts, unanswered } = await lookUp(
    rows.map((r) => r.source).filter(isGitHubSource),
  );
  await saveAccounts(db, accounts, now);

  // Every recent source with a date, so days from earlier runs settle too.
  const { results: dated } = await db
    .prepare(
      `SELECT source, status, account_created AS day FROM held_sources
       WHERE account_created IS NOT NULL AND held_at > ?1`,
    )
    .bind(now - SAME_DAY_WINDOW_MS)
    .all<{ source: string; status: string; day: string }>();
  const byDay = new Map<string, typeof dated>();
  for (const row of dated) {
    byDay.set(row.day, [...(byDay.get(row.day) ?? []), row]);
  }
  const batch: string[] = [];
  const approve: string[] = [];
  for (const [day, sources] of byDay) {
    const owners = new Set(sources.map((r) => ownerOf(r.source)));
    if (owners.size >= SAME_DAY_ACCOUNTS) {
      batch.push(...sources.map((r) => r.source));
      if (sources.some((r) => r.status === "unchecked")) {
        console.warn(
          `Held new sources from ${owners.size} accounts created on ${day}. Review them on /dev.`,
        );
      }
      continue;
    }
    // An account without an answer could still complete this day's batch.
    if (new Set([...owners, ...unanswered]).size >= SAME_DAY_ACCOUNTS) continue;
    approve.push(...sources.map((r) => r.source));
  }
  // The status is checked here, not above: an admin may have decided meanwhile.
  const [held, approved] = await db.batch([
    db
      .prepare(
        `UPDATE held_sources SET status = 'held', same_day_batch = 1
         WHERE source IN (SELECT value FROM json_each(?1))
           AND status IN ('unchecked', 'held') AND same_day_batch = 0`,
      )
      .bind(JSON.stringify(batch)),
    db
      .prepare(
        `UPDATE held_sources SET status = 'approved', decided_at = ?2
         WHERE source IN (SELECT value FROM json_each(?1))
           AND status = 'unchecked'`,
      )
      .bind(JSON.stringify(approve), now),
  ]);
  return {
    checked: accounts.length,
    unanswered: unanswered.size,
    batched: held!.meta.changes,
    approved: approved!.meta.changes,
  };
}

const ownerOf = (source: string) => source.split("/")[0]!;

async function lookUp(sources: string[]) {
  const accounts: Account[] = [];
  const unanswered = new Set<string>();
  const queue = sources.values();
  const work = async () => {
    // Shared, so each source is taken once.
    for (const source of queue) {
      const account = await fetchAccountCreated(ownerOf(source));
      if (account.status === "gone") {
        accounts.push({ source, created: null, repoId: null });
        continue;
      }
      // The id is what gives away a blocked repo under a new name.
      const repo =
        account.status === "ok" ? await resolveRepoIdentity(source) : null;
      if (
        account.status === "unknown" ||
        repo?.status === "rate_limited" ||
        repo?.status === "error"
      ) {
        unanswered.add(ownerOf(source));
        continue;
      }
      accounts.push({
        source,
        created: account.created,
        repoId: repo?.status === "ok" ? repo.repoId : null,
      });
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, work));
  return { accounts, unanswered };
}

async function saveAccounts(
  db: D1Database,
  accounts: Account[],
  now: number,
): Promise<void> {
  if (accounts.length === 0) return;
  const { results: names } = await db
    .prepare(
      `SELECT DISTINCT github_repo_id AS repoId, source FROM skills
       WHERE github_repo_id IN (SELECT value FROM json_each(?1))`,
    )
    .bind(JSON.stringify(accounts.flatMap((a) => a.repoId ?? [])))
    .all<{ repoId: number; source: string }>();
  const renamedBlock = (a: Account) =>
    names.some(
      (n) =>
        n.repoId === a.repoId &&
        !isSameSource(n.source, a.source) &&
        isBlockedSource(n.source),
    );
  await db.batch([
    db
      .prepare(
        `UPDATE held_sources
         SET account_created = j.value ->> 'created',
             account_gone = (j.value ->> 'created') IS NULL
         FROM json_each(?1) j WHERE held_sources.source = j.value ->> 'source'`,
      )
      .bind(JSON.stringify(accounts)),
    db.prepare(
      `UPDATE held_sources SET status = 'held'
         WHERE status = 'unchecked' AND account_gone = 1`,
    ),
    db
      .prepare(
        `UPDATE held_sources SET status = 'rejected', decided_at = ?2
         WHERE source IN (SELECT value FROM json_each(?1))
           AND status IN ('unchecked', 'held')`,
      )
      .bind(
        JSON.stringify(accounts.filter(renamedBlock).map((a) => a.source)),
        now,
      ),
  ]);
}

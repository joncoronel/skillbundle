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
  /** 0 when GitHub has no such repo. */
  repoId: number;
};
export type AccountCheck = {
  checked: number;
  /** Accounts GitHub gave no answer for. The next run asks again. */
  unanswered: number;
  /** New names for repos we already have: refused if blocked, else let in. */
  renamedBlocked: number;
  renamedListed: number;
  /** Sources held because their accounts were created on the same day. */
  batched: number;
  approved: number;
};

/**
 * Decides which waiting sources the next sync may list. The port of Convex's
 * `checkAccounts` and `releaseRenamed`; the rules are in convex/lib/sourceHold.ts.
 *
 * GitHub is asked about each source once. The rest works from what was saved, in
 * an order that matters: blocked repos under a new name go first, then same-day
 * batches are held, and only then is anything let in.
 */
export async function checkAccounts(
  db: D1Database,
  now: number,
  /** False when today's list is incomplete, so a batch may look too small. */
  { mayApprove }: { mayApprove: boolean },
): Promise<AccountCheck> {
  const { checked, unanswered } = await saveLookups(db, now);
  const renamed = await findRenamed(db, now);
  const renamedBlocked = await decide(db, renamed.blocked, "rejected", now);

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
  const small: string[] = [];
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
    small.push(
      ...sources.filter((r) => r.status === "unchecked").map((r) => r.source),
    );
  }
  const { meta: held } = await db
    .prepare(
      `UPDATE held_sources SET status = 'held', same_day_batch = 1
       WHERE source IN (SELECT value FROM json_each(?1))
         AND status IN ('unchecked', 'held') AND same_day_batch = 0`,
    )
    .bind(JSON.stringify(batch))
    .run();

  return {
    checked,
    unanswered: unanswered.size,
    renamedBlocked,
    renamedListed: mayApprove
      ? await decide(db, renamed.listed, "approved", now)
      : 0,
    batched: held.changes,
    approved: mayApprove ? await decide(db, small, "approved", now) : 0,
  };
}

const ownerOf = (source: string) => source.split("/")[0]!;

/**
 * Settles sources that still wait. The conditions are checked in the write: an
 * admin may have decided meanwhile, and only an admin lets a batch in.
 */
async function decide(
  db: D1Database,
  sources: string[],
  status: "approved" | "rejected",
  now: number,
): Promise<number> {
  const { meta } = await db
    .prepare(
      `UPDATE held_sources SET status = ?2, decided_at = ?3
       WHERE source IN (SELECT value FROM json_each(?1))
         AND status IN ('unchecked', 'held')
         AND (?2 = 'rejected' OR same_day_batch = 0)`,
    )
    .bind(JSON.stringify(sources), status, now)
    .run();
  return meta.changes;
}

/** Asks GitHub about each new source, popular holds too so they count towards a
 *  batch, and saves the answers. */
async function saveLookups(db: D1Database, now: number) {
  const { results: rows } = await db
    .prepare(
      `SELECT source FROM held_sources
       WHERE status IN ('unchecked', 'held') AND held_at > ?1
         AND github_repo_id IS NULL AND account_gone = 0
       ORDER BY held_at LIMIT ?2`,
    )
    .bind(now - HOLD_MS, ACCOUNT_CHECKS)
    .all<{ source: string }>();

  const accounts: Account[] = [];
  const unanswered = new Set<string>();
  const queue = rows
    .map((r) => r.source)
    .filter(isGitHubSource)
    .values();
  const work = async () => {
    // Shared, so each source is taken once.
    for (const source of queue) {
      const account = await fetchAccountCreated(ownerOf(source));
      if (account.status === "gone") {
        accounts.push({ source, created: null, repoId: 0 });
        continue;
      }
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
        repoId: repo?.status === "ok" ? repo.repoId : 0,
      });
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, work));

  await db.batch([
    db
      .prepare(
        `UPDATE held_sources
         SET account_created = j.value ->> 'created',
             account_gone = (j.value ->> 'created') IS NULL,
             github_repo_id = j.value ->> 'repoId'
         FROM json_each(?1) j WHERE held_sources.source = j.value ->> 'source'`,
      )
      .bind(JSON.stringify(accounts)),
    db.prepare(
      `UPDATE held_sources SET status = 'held'
       WHERE status = 'unchecked' AND account_gone = 1`,
    ),
  ]);
  return { checked: accounts.length, unanswered };
}

/**
 * Waiting repos that we already have under another name, by GitHub's id. Looked
 * for every day, because the old name gets its id from a later part of the run and may not
 * have one yet.
 */
async function findRenamed(db: D1Database, now: number) {
  const { results } = await db
    .prepare(
      `SELECT h.source, h.status, s.source AS name,
              min(s.is_public_add) AS only_public
       FROM held_sources h
       CROSS JOIN skills s ON s.github_repo_id = h.github_repo_id
       WHERE h.status IN ('unchecked', 'held') AND h.github_repo_id > 0
         AND (h.held_at > ?1 OR h.same_day_batch = 1)
       GROUP BY h.source, s.source`,
    )
    .bind(now - HOLD_MS)
    .all<{
      source: string;
      status: string;
      name: string;
      only_public: number;
    }>();
  const others = results.filter((r) => !isSameSource(r.name, r.source));
  const blocked = new Set(
    others.filter((r) => isBlockedSource(r.name)).map((r) => r.source),
  );
  // Old public adds don't make a source known, same as in holdNewSources. Small
  // sources go through the day check instead.
  const listed = new Set(
    others
      .filter((r) => r.status === "held" && r.only_public === 0)
      .map((r) => r.source)
      .filter((source) => !blocked.has(source)),
  );
  return { blocked: [...blocked], listed: [...listed] };
}

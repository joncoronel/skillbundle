import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { appDay } from "../../convex/lib/appDay";
import {
  listSkills,
  SkillsApiAuthError,
  SkillsApiNotFoundError,
  SkillsApiRateLimitError,
} from "../../convex/lib/skillsApi";
import { checkAccounts, type AccountCheck } from "./check-accounts";
import { delistBlocked, delistUnseen, type Unsettled } from "./delist";
import type { Env } from "./env";
import { pruneHistory } from "./prune-history";
import { listUnseen, refreshBatch, REFRESH_BATCH } from "./refresh-unseen";
import { upsertSkills } from "./upsert-skills";

/** The longest the walk, and then the refresh, waits on rate limits in total. */
const MAX_WAIT_SECONDS = 3 * 60 * 60;
/** skills.sh can answer "retry after 0". */
const MIN_WAIT_SECONDS = 10;

/** The most skills.sh returns in one page. */
export const PAGE_SIZE = 500;

const RETRY = {
  retries: { limit: 5, delay: "1 minute", backoff: "constant" },
  timeout: "10 minutes",
} as const;

type WalkResult = {
  synced: number;
  pagesQueued: number;
  rowsWritten: number;
  /** False when the walk gave up and the rest of the list was skipped. */
  complete: boolean;
};

export type SyncResult = {
  walk: WalkResult;
  refresh: {
    refreshed: number;
    gone: number;
    failed: number;
    complete: boolean;
  };
  delisted: number;
  blocked: number;
  /** Null when it gave up. */
  accounts: AccountCheck | null;
  historyPruned: number;
  /** Parts that gave up. The rest still ran, and tomorrow's run tries again. */
  failed: string[];
};

type PageResult =
  | { waitSeconds: number }
  | {
      count: number;
      hasMore: boolean;
      pagesQueued: number;
      rowsWritten: number;
    };

/**
 * Once a day: reads the skills.sh leaderboard, then looks after the skills that
 * aren't on it. One part failing doesn't stop the ones after it.
 */
export class DailySync extends WorkflowEntrypoint<Env> {
  async run(
    event: WorkflowEvent<unknown>,
    step: WorkflowStep,
  ): Promise<SyncResult> {
    // From the event, not the clock: `run` starts over when the Workflow
    // resumes, and everything has to land on the same day.
    const now = event.timestamp.getTime();
    const day = appDay(now);
    const failed: string[] = [];
    /** Runs one part, so that it giving up doesn't stop the ones after it. */
    const part = async <T>(name: string, run: () => Promise<T>) => {
      try {
        return await run();
      } catch (e) {
        console.error(`Daily sync: "${name}" gave up`, e);
        failed.push(name);
        return null;
      }
    };
    /** Repeats `batch` until it finds nothing more, and adds up its counts. */
    const untilEmpty = async (name: string, batch: () => Promise<number>) => {
      let total = 0;
      await part(name, async () => {
        for (let i = 0; ; i++) {
          const n = await step.do(`${name} ${i}`, RETRY, batch);
          if (n === 0) break;
          total += n;
        }
      });
      return total;
    };

    // First, so a source blocked today is gone before the hour-long parts.
    const blocked = await untilEmpty("delist blocked", () =>
      delistBlocked(this.env, now),
    );
    const walk = await walkLeaderboard(this.env, step, day);
    if (!walk.complete) failed.push("walk");

    // A walk that stopped early may have seen only some of a batch.
    const accounts = await part("check accounts", () =>
      step.do("check accounts", RETRY, () =>
        checkAccounts(this.env.DB, now, { mayApprove: walk.complete }),
      ),
    );

    // After the walk, so it only asks about skills the walk didn't see.
    const { failedIds, askedUpTo, ...refresh } = await refreshUnseen(
      this.env,
      step,
      day,
    );
    if (!refresh.complete) failed.push("refresh");

    // Only once the refresh had its chance to find them alive. An incomplete walk
    // doesn't matter here: 30 days absorb it.
    const delisted = refresh.complete
      ? await untilEmpty("delist unseen", () =>
          delistUnseen(this.env, now, { failedIds, askedUpTo }),
        )
      : 0;

    let historyPruned = 0;
    await part("prune history", async () => {
      let from: number | null = 0;
      while (from !== null) {
        const start: number = from;
        const pruned = await step.do(`prune history from ${start}`, RETRY, () =>
          pruneHistory(this.env.DB, start, now),
        );
        historyPruned += pruned.deleted;
        from = pruned.next;
      }
    });

    const result = {
      walk,
      refresh,
      delisted,
      blocked,
      accounts,
      historyPruned,
      failed,
    };
    console.log("Daily sync", JSON.stringify(result));
    return result;
  }
}

/** Sleeps when skills.sh says to, up to a total. */
function rateLimits(step: WorkflowStep, name: string) {
  let waits = 0;
  let waited = 0;
  /** False when it has waited long enough and should give up. */
  return async (retryAfter: number): Promise<boolean> => {
    const seconds = Math.max(retryAfter, MIN_WAIT_SECONDS);
    waited += seconds;
    if (waited > MAX_WAIT_SECONDS) return false;
    waits++;
    await step.sleep(`${name} rate limit ${waits}`, seconds * 1000);
    return true;
  };
}

/**
 * The leaderboard, 500 skills a page. One step per page, so a failure retries
 * that page and never the walk. A page that still fails ends the walk early: the
 * skills after it keep yesterday's counts.
 */
async function walkLeaderboard(
  env: Env,
  step: WorkflowStep,
  day: string,
): Promise<WalkResult> {
  const total = { synced: 0, pagesQueued: 0, rowsWritten: 0 };
  const wait = rateLimits(step, "walk");
  let page = 0;
  const gaveUp = (why: unknown) => {
    console.error(
      `Daily sync GAVE UP at page ${page}. Skills from rank ${page * PAGE_SIZE + 1} on were not updated today.`,
      why,
    );
    return { ...total, complete: false };
  };
  for (;;) {
    let result: PageResult;
    try {
      result = await step.do(`page ${page}`, RETRY, () =>
        syncPage(env, page, day),
      );
    } catch (e) {
      return gaveUp(e);
    }
    if ("waitSeconds" in result) {
      if (!(await wait(result.waitSeconds))) {
        return gaveUp("Rate limited too long");
      }
      continue;
    }
    total.synced += result.count;
    total.pagesQueued += result.pagesQueued;
    total.rowsWritten += result.rowsWritten;
    page++;
    if (!result.hasMore || result.count === 0) break;
  }
  return { ...total, complete: true };
}

/** Looks up the skills no list has reported lately (refresh-unseen.ts). */
async function refreshUnseen(
  env: Env,
  step: WorkflowStep,
  day: string,
): Promise<SyncResult["refresh"] & Unsettled> {
  const total = { refreshed: 0, gone: 0 };
  // A batch that waited for a rate limit can fail on the same skill twice.
  const failed = new Set<number>();
  let askedUpTo: number | null = null;
  const result = (complete: boolean) => ({
    ...total,
    failed: failed.size,
    complete,
    failedIds: [...failed],
    askedUpTo,
  });
  const wait = rateLimits(step, "refresh");
  try {
    const list = await step.do("list unseen", RETRY, async () => {
      const since = Date.now();
      return { since, ...(await listUnseen(env, since)) };
    });
    const { since, ids } = list;
    askedUpTo = list.askedUpTo;
    for (let from = 0; from < ids.length;) {
      const batch = await step.do(`refresh ${from}`, RETRY, () =>
        refreshBatch(env, ids.slice(from, from + REFRESH_BATCH), {
          since,
          day,
        }),
      );
      total.refreshed += batch.refreshed;
      total.gone += batch.gone;
      batch.failedIds.forEach((id) => failed.add(id));
      if (batch.waitSeconds === undefined) {
        from += REFRESH_BATCH;
        continue;
      }
      // The same batch again. Skills that were gone are asked and counted twice.
      if (!(await wait(batch.waitSeconds))) {
        throw new Error("Rate limited too long");
      }
    }
    return result(true);
  } catch (e) {
    console.error("Daily sync: the refresh gave up", e);
    return result(false);
  }
}

async function syncPage(
  env: Env,
  page: number,
  day: string,
): Promise<PageResult> {
  let response;
  try {
    response = await listSkills(
      { oidcToken: null, apiKey: env.SKILLS_SH_API_KEY },
      { view: "all-time", page, perPage: PAGE_SIZE },
    );
  } catch (e) {
    // Returned rather than thrown: waiting as told is not a failed attempt.
    if (e instanceof SkillsApiRateLimitError) {
      return { waitSeconds: e.retryAfterSeconds };
    }
    // These fail the same way every time.
    if (
      e instanceof SkillsApiAuthError ||
      e instanceof SkillsApiNotFoundError
    ) {
      throw new NonRetryableError(e.message);
    }
    throw e;
  }

  const { pagesQueued, rowsWritten } = await upsertSkills(
    env.DB,
    response.data.map((s, i) => ({
      source: s.source,
      skillId: s.slug,
      name: s.name,
      installs: s.installs,
      isDuplicate: s.isDuplicate ?? false,
      rank: page * PAGE_SIZE + i + 1,
    })),
    { feed: "all-time", day },
  );
  return {
    count: response.data.length,
    hasMore: response.pagination.hasMore,
    pagesQueued,
    rowsWritten,
  };
}

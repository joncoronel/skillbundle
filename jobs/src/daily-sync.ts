import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { appDay } from "../../shared/appDay";
import {
  listSkills,
  SkillsApiAuthError,
  SkillsApiNotFoundError,
  SkillsApiRateLimitError,
} from "../../shared/skillsApi";
import { listRequested } from "./add-requested";
import { checkAccounts, type AccountCheck } from "./check-accounts";
import { updateCurated, type CuratedResult } from "./curated";
import { delistBlocked, delistUnseen, type Unsettled } from "./delist";
import { enrich, type EnrichResult } from "./enrich";
import type { SavedRun } from "../../src/server/d1/admin";
import type { Env } from "./env";
import { pruneHistory } from "./prune-history";
import { listUnseen, refreshBatch, REFRESH_BATCH } from "./refresh-unseen";
import { updateFiles, type FilesResult } from "./skill-files";
import { skillsAuth } from "./skills-auth";
import { rateLimits, RETRY, untilEmpty } from "./steps";
import { clearListings } from "./live";
import { updateSearch, type SearchResult } from "./search-index";
import { upkeep, type UpkeepResult } from "./upkeep";
import { upsertSkills } from "./upsert-skills";

/** The most skills.sh returns in one page. */
export const PAGE_SIZE = 500;

type WalkResult = {
  synced: number;
  pagesQueued: number;
  rowsWritten: number;
  /** False when the walk gave up and the rest of the list was skipped. */
  complete: boolean;
  /** Pages read with the API key, because the token failed (skills-auth.ts). */
  pagesOnKey: number;
};

export type SyncResult = {
  /** Null when it gave up. */
  official: CuratedResult | null;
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
  files: FilesResult;
  enriched: EnrichResult;
  upkeep: UpkeepResult;
  search: SearchResult | null;
  historyPruned: number;
  /** Parts that gave up. The rest still ran, and tomorrow's run tries again. */
  failed: string[];
};

type PageResult =
  | { waitSeconds: number }
  | {
      count: number;
      hasMore: boolean;
      onKey: boolean;
      pagesQueued: number;
      rowsWritten: number;
    };

/**
 * When this run was due. A scheduled run's `timestamp` is when Cloudflare queued it,
 * which is right after the run before it, so up to a day early.
 */
export const runTime = (
  event: Pick<WorkflowEvent<unknown>, "timestamp" | "schedule">,
) => event.schedule?.scheduledTime ?? event.timestamp.getTime();

/**
 * Once a day: reads the skills.sh leaderboard, updates the SKILL.md files, then
 * looks after the skills that aren't on the list. One part failing doesn't stop the ones after it.
 */
export class DailySync extends WorkflowEntrypoint<Env> {
  async run(
    event: WorkflowEvent<unknown>,
    step: WorkflowStep,
  ): Promise<SyncResult> {
    // From the event, not the clock: `run` starts over when the Workflow
    // resumes, and everything has to land on the same day.
    const now = runTime(event);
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

    await part("note start", () =>
      step.do("note start", RETRY, () =>
        saveRun(this.env, { id: event.instanceId, startedAt: now }),
      ),
    );
    // First, so a source blocked today is gone before the hour-long parts.
    const blocked = await untilEmpty(step, part, "delist blocked", () =>
      delistBlocked(this.env, now),
    );
    // Before the walk: a skill the walk sees again after this is on the leaderboard.
    const official = await part("official skills", () =>
      step.do("official skills", RETRY, () => updateCurated(this.env)),
    );
    const walk = await walkLeaderboard(this.env, step, day);
    if (!walk.complete) failed.push("walk");

    // They show install counts, which have just changed.
    await part("clear listings", () =>
      step.do("clear listings", () => clearListings(this.env)),
    );

    // A walk that stopped early may have seen only some of a batch.
    const accounts = await part("check accounts", () =>
      step.do("check accounts", RETRY, () =>
        checkAccounts(this.env.DB, now, { mayApprove: walk.complete }),
      ),
    );

    // Skills people added, if the job that lists them at once couldn't be started. Their
    // files are fetched next.
    await untilEmpty(step, part, "list requested", async () => {
      const ids = await listRequested(this.env);
      return ids.length;
    });

    // Before the delisting: fetching its file is what keeps a GitHub-only skill.
    const files = await updateFiles(this.env, step, part);

    // After the walk, so it only asks about skills the walk didn't see.
    const { failedIds, askedUpTo, ...refresh } = await refreshUnseen(
      this.env,
      step,
      day,
      walk.complete ? (official?.seenAt ?? null) : null,
    );
    if (!refresh.complete) failed.push("refresh");

    // Only once the refresh had its chance to find them alive. An incomplete walk
    // doesn't matter here: 30 days absorb it.
    const delisted = refresh.complete
      ? await untilEmpty(step, part, "delist unseen", () =>
          delistUnseen(this.env, now, { failedIds, askedUpTo }),
        )
      : 0;

    // After the delisting, so nothing is spent on a skill that just left.
    const enriched = await enrich(this.env, step, part);

    const upkept = await upkeep(this.env, step, part);

    // Last of what visitors see, so they find the day's changes in one go.
    const search = await updateSearch(this.env, step, part);
    await part("clear listings again", () =>
      step.do("clear listings again", () => clearListings(this.env)),
    );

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
      official,
      walk,
      refresh,
      delisted,
      blocked,
      accounts,
      files,
      enriched,
      upkeep: upkept,
      search,
      historyPruned,
      failed,
    };
    console.log("Daily sync", JSON.stringify(result));
    await part("note end", () =>
      step.do("note end", RETRY, () =>
        saveRun(this.env, {
          id: event.instanceId,
          startedAt: now,
          end: {
            at: Date.now(),
            failed,
            synced: walk.synced,
            refreshed: refresh.refreshed,
          },
        }),
      ),
    );
    return result;
  }
}

/** For the admin page (src/server/d1/admin.ts). A run that ends after a newer one has
 *  started leaves the newer one's row alone. */
async function saveRun(env: Env, run: SavedRun) {
  await env.DB.prepare(
    `INSERT INTO app_state (key, value, updated_at) VALUES ('daily-sync', ?1, ?2)
     ON CONFLICT (key) DO UPDATE SET
       value = excluded.value, updated_at = excluded.updated_at
     WHERE value ->> 'startedAt' <= excluded.value ->> 'startedAt'`,
  )
    .bind(JSON.stringify(run), Date.now())
    .run();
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
  const total = { synced: 0, pagesQueued: 0, rowsWritten: 0, pagesOnKey: 0 };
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
    if (result.onKey) total.pagesOnKey++;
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
  officialSeenAt: number | null,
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
      return { since, ...(await listUnseen(env, since, officialSeenAt)) };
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
  const auth = await skillsAuth(env);
  let response;
  try {
    response = await listSkills(auth, {
      view: "all-time",
      page,
      perPage: PAGE_SIZE,
    });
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
    // Cleared by the request itself when skills.sh refuses it.
    onKey: auth.oidcToken === null,
    pagesQueued,
    rowsWritten,
  };
}

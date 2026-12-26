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
import type { Env } from "./env";
import { upsertSkills } from "./upsert-skills";

/** The most skills.sh returns in one page. */
export const PAGE_SIZE = 500;

export type SyncResult = {
  synced: number;
  pagesQueued: number;
  rowsWritten: number;
  /** False when a page kept failing and the rest of the list was skipped. */
  complete: boolean;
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
 * The daily walk of the skills.sh leaderboard, about 190 pages.
 *
 * One step per page, so a failure retries that page and never the walk. A page
 * that still fails ends the walk early and says so: the skills after it keep
 * yesterday's counts, and the 30 days before a skill is delisted absorb it.
 */
export class DailySync extends WorkflowEntrypoint<Env> {
  async run(
    event: WorkflowEvent<unknown>,
    step: WorkflowStep,
  ): Promise<SyncResult> {
    // From the event, not the clock: `run` starts over when the Workflow
    // resumes, and every page has to land on the same day.
    const day = appDay(event.timestamp.getTime());
    const total = { synced: 0, pagesQueued: 0, rowsWritten: 0 };

    let page = 0;
    let waits = 0;
    for (;;) {
      let result: PageResult;
      try {
        result = await step.do(
          `page ${page}`,
          {
            retries: { limit: 5, delay: "1 minute", backoff: "constant" },
            timeout: "5 minutes",
          },
          () => syncPage(this.env, page, day),
        );
      } catch (e) {
        console.error(
          `Daily sync GAVE UP at page ${page}. Skills from rank ${page * PAGE_SIZE + 1} on were not updated today.`,
          e,
        );
        return { ...total, complete: false };
      }

      if ("waitSeconds" in result) {
        waits++;
        await step.sleep(`rate limit ${waits}`, result.waitSeconds * 1000);
        continue;
      }
      total.synced += result.count;
      total.pagesQueued += result.pagesQueued;
      total.rowsWritten += result.rowsWritten;
      page++;
      if (!result.hasMore || result.count === 0) break;
    }
    console.log(
      `Daily sync: ${total.synced} skills, ${total.pagesQueued} pages queued, ${total.rowsWritten} rows written`,
    );
    return { ...total, complete: true };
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
    { origin: "all-time", day },
  );
  return {
    count: response.data.length,
    hasMore: response.pagination.hasMore,
    pagesQueued,
    rowsWritten,
  };
}

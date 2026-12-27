import type { WorkflowStep } from "cloudflare:workers";

export const RETRY = {
  retries: { limit: 5, delay: "1 minute", backoff: "constant" },
  timeout: "10 minutes",
} as const;

/** The longest one part waits on rate limits in total. */
const MAX_WAIT_SECONDS = 3 * 60 * 60;
/** skills.sh can answer "retry after 0". */
const MIN_WAIT_SECONDS = 10;
/** For GitHub, which says how long only sometimes. Its longest limit is an hour. */
export const GITHUB_WAIT_SECONDS = 10 * 60;
/** With fewer items than this and no answer for any, it may be the items that fail
 *  and not the service. */
export const OUTAGE_MIN = 10;
/** This many chunks failing in a row means the service is down, not a few items. */
const MAX_FAILED_CHUNKS = 3;

/** The service is down or limiting us, so asking it for more is pointless. */
export class OutageError extends Error {}

/** Sleeps when a service says to, up to a total. */
export function rateLimits(step: WorkflowStep, name: string) {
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
 * Runs `work` on `items` in chunks, one step each.
 *
 * `work` returns `waitSeconds` when it was cut off. It then gets the same chunk
 * again, so it has to skip what it already did. A chunk that keeps failing is
 * passed over. Lists come in random order, so that the items next to a bad one
 * aren't the same every day, and a few bad ones don't end up in a row.
 */
export async function inChunks<T, R extends Record<string, number>>(
  step: WorkflowStep,
  name: string,
  items: T[],
  size: number,
  work: (chunk: T[]) => Promise<R & { waitSeconds?: number }>,
  done: (result: R) => void,
): Promise<void> {
  const wait = rateLimits(step, name);
  let failedInARow = 0;
  let failed = 0;
  for (let from = 0; from < items.length;) {
    let result: R & { waitSeconds?: number };
    try {
      // step.do's type can't tell that counts are plain data.
      result = (await step.do<Record<string, number | undefined>>(
        `${name} ${from}`,
        RETRY,
        () => work(items.slice(from, from + size)),
      )) as typeof result;
    } catch (e) {
      if (++failedInARow >= MAX_FAILED_CHUNKS) {
        throw new OutageError(`"${name}" keeps failing`, { cause: e });
      }
      failed++;
      console.error(`"${name}" passed over ${size} items from ${from}`, e);
      from += size;
      continue;
    }
    failedInARow = 0;
    done(result);
    if (result.waitSeconds === undefined) {
      from += size;
    } else if (!(await wait(result.waitSeconds))) {
      throw new OutageError("Rate limited too long");
    }
  }
  if (failed > 0) throw new Error(`${failed} chunks of "${name}" failed`);
}

/** Runs `work` on every item, at most `limit` at a time. */
export async function eachOf<T>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  // The workers share the iterator, so each item is taken once.
  const queue = items.values();
  await Promise.all(
    Array.from({ length: limit }, async () => {
      for (const item of queue) await work(item);
    }),
  );
}

/** Runs one part of the daily job. Null when it gave up, which stops nothing after
 *  it. */
export type Part = <T>(
  name: string,
  run: () => Promise<T>,
) => Promise<T | null>;

/** Adds a chunk's counts to a running total. */
export const addTo =
  <K extends string>(sum: Record<K, number>) =>
  (result: Record<K, number>): void => {
    for (const key of Object.keys(sum) as K[]) sum[key] += result[key];
  };

/** Repeats `batch` until it finds nothing more, and adds up its counts. */
export async function untilEmpty(
  step: WorkflowStep,
  part: Part,
  name: string,
  batch: () => Promise<number>,
): Promise<number> {
  let total = 0;
  await part(name, async () => {
    for (let i = 0; ; i++) {
      const n = await step.do(`${name} ${i}`, RETRY, batch);
      if (n === 0) break;
      total += n;
    }
  });
  return total;
}

import type { SyncRuns } from "./d1/admin";

/** Has the jobs Worker list the approved requests (jobs/src/add-requested.ts). If it can't
 *  be started, the next daily sync does it. */
export async function startListing(
  job: Pick<SyncRuns, "create"> | undefined,
): Promise<void> {
  try {
    await job?.create({ id: `add-${crypto.randomUUID()}` });
  } catch (e) {
    console.error("Could not start listing requested skills", e);
  }
}

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { dropCollection } from "../../shared/typesense";
import type { Env } from "./env";
import { isLive } from "./live";
import { fillIndex, type SearchResult } from "./search-index";
import { RETRY } from "./steps";

/**
 * Empties the search index and fills it again, for when its fields changed
 * (shared/typesense.ts): Typesense reads them only when a collection is made. By hand
 * only, and in this order:
 *
 *   1. `pnpm deploy:jobs:production`. The fields are in this Worker's code, so without it
 *      the old ones are made again.
 *   2. `cf workflows instances create rebuild-search-production --instance-id rebuild-<date>`
 *   3. Then deploy the site that uses the new fields.
 *
 * Search finds nothing until the refill is done, about two minutes. Not while the daily
 * sync is updating search: the last to start wins and the other stops with an error.
 */
export class RebuildSearch extends WorkflowEntrypoint<Env> {
  run(_event: WorkflowEvent<unknown>, step: WorkflowStep) {
    return rebuildSearch(this.env, step);
  }
}

export async function rebuildSearch(
  env: Env,
  step: WorkflowStep,
): Promise<SearchResult> {
  if (!isLive(env)) throw new NonRetryableError("LIVE_EFFECTS is off here");
  await step.do("drop", RETRY, () => dropCollection());
  return fillIndex(env, step);
}

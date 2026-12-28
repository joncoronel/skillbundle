import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { dropCollection, ensureCollection } from "../../shared/typesense";
import type { Env } from "./env";
import { isLive } from "./live";
import { updateSearch, type SearchResult } from "./search-index";
import { RETRY } from "./steps";

/**
 * Empties the search index and fills it again, for when its fields changed
 * (shared/typesense.ts): Typesense reads them only when a collection is made. Also
 * what makes the first one for a new environment. By hand only:
 *
 *   cf workflows instances create rebuild-search-production --instance-id rebuild-<date>
 *
 * Search finds nothing until the refill is done, about two minutes. Not while the
 * daily sync is updating search: the two would take turns removing each other's work.
 */
export class RebuildSearch extends WorkflowEntrypoint<Env> {
  run(_event: WorkflowEvent<unknown>, step: WorkflowStep) {
    return rebuildSearch(this.env, step);
  }
}

export async function rebuildSearch(
  env: Env,
  step: WorkflowStep,
): Promise<SearchResult | null> {
  if (!isLive(env)) throw new NonRetryableError("LIVE_EFFECTS is off here");
  await step.do("drop", RETRY, () => dropCollection());
  await step.do("create", RETRY, () => ensureCollection());
  // No `part`, so a failure fails the run instead of being reported as one of many.
  return updateSearch(env, step, (_name, run) => run());
}

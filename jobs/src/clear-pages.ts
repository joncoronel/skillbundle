import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import type { Env } from "./env";
import { clearQueuedPages } from "./live";

/** Every 10 minutes: clears the changed skill pages from the site's cache. */
export class ClearPages extends WorkflowEntrypoint<Env> {
  async run(_event: WorkflowEvent<unknown>, step: WorkflowStep) {
    // No retries: the next run is 10 minutes away, and what failed is still queued.
    const result = await step.do(
      "clear",
      { retries: { limit: 0, delay: 0 } },
      () => clearQueuedPages(this.env),
    );
    if (result.failed) throw new Error("The site refused to clear its pages");
    return result;
  }
}

import type { WorkflowStep } from "cloudflare:workers";
import { hasCategorizeKey } from "../../shared/categorize";
import { dropBelowFloor, listWaiting } from "./ai-floor";
import {
  AUDITS_PER_STEP,
  fetchAudits,
  listAuditsDue,
  type AuditResult,
} from "./audits";
import {
  embedSkills,
  EMBEDDINGS_PER_STEP,
  type EmbedResult,
} from "./embed-skills";
import type { Env } from "./env";
import { addTo, inChunks, RETRY, untilEmpty, type Part } from "./steps";
import { tagSkills, TAGS_PER_STEP, type TagResult } from "./tag-skills";

export type EnrichResult = {
  audits: AuditResult;
  vectors: EmbedResult;
  categories: TagResult;
  /** Too small for the paid work, and taken out of its queues. */
  belowFloor: number;
};

/** What a skill gets besides its file: security verdicts, a vector for repo
 *  matching and similar skills, and categories. The last two are paid for by the
 *  skill, so each has a floor of installs (shared/aiFloor.ts). */
export async function enrich(
  env: Env,
  step: WorkflowStep,
  part: Part,
): Promise<EnrichResult> {
  const total: EnrichResult = {
    audits: { checked: 0, changed: 0, unanswered: 0 },
    vectors: { embedded: 0, refused: 0 },
    categories: { tagged: 0, refused: 0, failed: 0 },
    belowFloor: 0,
  };
  await part("audits", async () => {
    const { ids, since } = await step.do("list audits", RETRY, async () => {
      const since = Date.now();
      return { ids: await listAuditsDue(env, since), since };
    });
    await inChunks(
      step,
      "audit",
      ids,
      AUDITS_PER_STEP,
      (chunk) => fetchAudits(env, chunk, since),
      addTo(total.audits),
    );
  });
  // First, so that a service being down never leaves these in the queues.
  total.belowFloor = await untilEmpty(step, part, "drop below the floor", () =>
    dropBelowFloor(env),
  );
  await part("vectors", async () => {
    const ids = await step.do("list vectors", RETRY, () =>
      listWaiting(env, "needs_embedding"),
    );
    await inChunks(
      step,
      "vector",
      ids,
      EMBEDDINGS_PER_STEP,
      (chunk) => embedSkills(env, chunk),
      addTo(total.vectors),
    );
  });
  await part("categories", async () => {
    if (!hasCategorizeKey()) throw new Error("CELERIS_API_KEY is not set");
    const ids = await step.do("list categories", RETRY, () =>
      listWaiting(env, "needs_tagging"),
    );
    await inChunks(
      step,
      "category",
      ids,
      TAGS_PER_STEP,
      (chunk) => tagSkills(env, chunk),
      addTo(total.categories),
    );
  });
  return total;
}

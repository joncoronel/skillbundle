import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CATEGORIES_VERSION, CATEGORY_KEYS } from "../../shared/categories";
import { MAX_INPUT_CHARS } from "../../shared/embeddings";
import {
  type categorizeSkill,
  TaggingInputRejectedError,
} from "../../shared/categorize";
import type { V1AuditEntry } from "../../shared/skillsApi";
import { skillPageTag } from "../../src/lib/cache-tags";
import { dropBelowFloor, listWaiting } from "../src/ai-floor";
import { fetchAudits, listAuditsDue } from "../src/audits";
import { embedSkills } from "../src/embed-skills";
import { tagSkills } from "../src/tag-skills";

const model = vi.fn<typeof categorizeSkill>();
const DAY = 86_400_000;
const SITE = "docs.example.com";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  model.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const all = async <T>(sql: string) =>
  (await env.DB.prepare(sql).all<T>()).results;
const run = (sql: string) => env.DB.prepare(sql).run();
const skill = (id: number) =>
  env.DB.prepare("SELECT * FROM skills WHERE id = ?")
    .bind(id)
    .first<Record<string, unknown>>();
const purges = async () =>
  (await all<{ tag: string }>("SELECT tag FROM pending_purges")).map(
    (r) => r.tag,
  );

/** A popular skill with a file, unless told otherwise. */
async function add(
  skillId: string,
  columns: Record<string, unknown> = {},
  body: string | null = `Body of ${skillId}`,
) {
  const row = {
    source: SITE,
    skill_id: skillId,
    name: skillId,
    description: `About ${skillId}`,
    installs: 1000,
    origin: "all-time",
    created_at: 0,
    last_seen_at: 0,
    content_updated_at: 1,
    ...columns,
  };
  const names = Object.keys(row);
  const { meta } = await env.DB.prepare(
    `INSERT INTO skills (${names.join()}) VALUES (${names.map(() => "?").join()})`,
  )
    .bind(...Object.values(row))
    .run();
  const id = meta.last_row_id;
  if (body !== null) {
    await env.DB.prepare("INSERT INTO skill_content VALUES (?, ?)")
      .bind(id, body)
      .run();
  }
  return id;
}

describe("audits", () => {
  const verdict = (
    status: V1AuditEntry["status"],
    more: Partial<V1AuditEntry> = {},
  ): V1AuditEntry => ({
    provider: "Snyk",
    slug: "snyk",
    status,
    summary: "ok",
    auditedAt: "2027-01-01",
    ...more,
  });
  /** skills.sh, with these audits for every skill. */
  const skillsSh = (audits: V1AuditEntry[] | number) => {
    const fetched = vi.fn(async () =>
      typeof audits === "number"
        ? new Response("", { status: audits })
        : Response.json({ audits }),
    );
    vi.stubGlobal("fetch", fetched);
    return fetched;
  };
  const check = async (id: number, audits: V1AuditEntry[] | number) => {
    skillsSh(audits);
    return fetchAudits(env, [id], Date.now() + 1);
  };
  const stored = async () =>
    (await all<Record<string, unknown>>("SELECT * FROM skill_audits"))[0];

  test("new skills are due, and the rest after a week", async () => {
    const now = Date.now();
    const fresh = await add("new", { needs_audit: 1 });
    const old = await add("old", { audit_fetched_at: now - 8 * DAY });
    await add("recent", { audit_fetched_at: now - 6 * DAY });
    await add("copy", { needs_audit: 1, is_duplicate: 1 });
    await add("gone", { needs_audit: 1, is_delisted: 1 });
    expect((await listAuditsDue(env, now)).sort()).toEqual([fresh, old].sort());
  });

  test("a first audit is stored and shown, without a verdict before it", async () => {
    const id = await add("a", { needs_audit: 1 });
    const audits = [verdict("warn", { riskLevel: "MEDIUM" })];
    expect(await check(id, audits)).toMatchObject({ checked: 1, changed: 0 });
    expect(await skill(id)).toMatchObject({
      worst_audit_status: "warn",
      worst_audit_risk_level: "MEDIUM",
      needs_audit: 0,
      audit_fetched_at: expect.any(Number),
    });
    expect(await stored()).toMatchObject({
      audits: JSON.stringify(audits),
      previous_worst_status: null,
      worst_status_changed_at: null,
    });
    expect(await purges()).toEqual([skillPageTag(SITE, "a")]);
  });

  test("a verdict that moves keeps the one before", async () => {
    const id = await add("a");
    await check(id, [verdict("pass", { riskLevel: "LOW" })]);
    const worse = [verdict("fail", { riskLevel: "HIGH" })];
    expect(await check(id, worse)).toMatchObject({ changed: 1 });
    expect(await stored()).toMatchObject({
      previous_worst_status: "pass",
      previous_worst_risk_level: "LOW",
      worst_status_changed_at: expect.any(Number),
    });
    // The same verdict again doesn't overwrite it.
    await check(id, [verdict("fail", { riskLevel: "HIGH", summary: "more" })]);
    expect(await stored()).toMatchObject({ previous_worst_status: "pass" });
  });

  test("a new date is stored, but doesn't rebuild the page", async () => {
    const id = await add("a");
    await check(id, [verdict("pass")]);
    await run("DELETE FROM pending_purges");
    const restamped = [verdict("pass", { auditedAt: "2027-02-02" })];
    expect(await check(id, restamped)).toMatchObject({ changed: 0 });
    expect((await stored())!.audits).toBe(JSON.stringify(restamped));
    expect(await purges()).toEqual([]);
    // New words under the same verdict do.
    await check(id, [verdict("pass", { summary: "new words" })]);
    expect(await purges()).toEqual([skillPageTag(SITE, "a")]);
  });

  test("a skill nobody audited is unknown, and not asked for again this week", async () => {
    const id = await add("a", { needs_audit: 1 });
    expect(await check(id, 404)).toMatchObject({ checked: 1, unanswered: 0 });
    expect(await skill(id)).toMatchObject({ worst_audit_status: "unknown" });
    expect(await listAuditsDue(env, Date.now())).toEqual([]);
  });

  test("a rate limit keeps what was done, and the repeat skips it", async () => {
    const since = Date.now() + 1;
    const ids = [];
    for (let i = 0; i < 12; i++)
      ids.push(await add(`s${i}`, { needs_audit: 1 }));
    let left = 7;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        left-- > 0
          ? Response.json({ audits: [] })
          : new Response("", { status: 429, headers: { "Retry-After": "30" } }),
      ),
    );
    const cut = await fetchAudits(env, ids, since);
    expect(cut).toMatchObject({ checked: 7, waitSeconds: 30 });
    await run(`UPDATE skills SET audit_fetched_at = ${since}
               WHERE audit_fetched_at IS NOT NULL`);
    const fetched = skillsSh([]);
    expect(await fetchAudits(env, ids, since)).toMatchObject({ checked: 5 });
    expect(fetched).toHaveBeenCalledTimes(5);
  });

  test("when skills.sh answers for none, the step fails", async () => {
    vi.stubGlobal("setTimeout", (fn: () => void) => queueMicrotask(fn));
    const ids = [];
    for (let i = 0; i < 10; i++)
      ids.push(await add(`s${i}`, { needs_audit: 1 }));
    skillsSh(500);
    await expect(fetchAudits(env, ids, Date.now() + 1)).rejects.toThrow(
      "none of 10",
    );
    expect(await listAuditsDue(env, Date.now())).toHaveLength(10);
  });

  test("an answer without a list doesn't erase a verdict", async () => {
    vi.stubGlobal("setTimeout", (fn: () => void) => queueMicrotask(fn));
    const id = await add("a");
    await check(id, [verdict("fail")]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({})),
    );
    const again = await fetchAudits(env, [id], Date.now() + 1);
    expect(again).toMatchObject({ checked: 0, unanswered: 1 });
    expect(await skill(id)).toMatchObject({ worst_audit_status: "fail" });
  });

  test("no answer keeps the skill due", async () => {
    vi.stubGlobal("setTimeout", (fn: () => void) => queueMicrotask(fn));
    const id = await add("a", { needs_audit: 1, worst_audit_status: "pass" });
    expect(await check(id, 500)).toMatchObject({ checked: 0, unanswered: 1 });
    expect(await skill(id)).toMatchObject({
      needs_audit: 1,
      worst_audit_status: "pass",
    });
  });
});

describe("the floor for paid work", () => {
  const both = { needs_embedding: 1, needs_tagging: 1 };

  test("popular, official and GitHub-only skills are worth it", async () => {
    const small = { ...both, installs: 99 };
    const ids = [
      await add("popular", { ...both, installs: 500 }),
      await add("official", { ...small, curated_owner: "acme" }),
      await add("only", { ...small, is_github_only: 1 }),
    ];
    await add("small", small);
    await add("gone", { ...both, is_delisted: 1 });
    expect((await listWaiting(env, "needs_embedding")).sort()).toEqual(ids);
    expect((await listWaiting(env, "needs_tagging")).sort()).toEqual(ids);
  });

  test("both take 100 installs, and an old vector stays until the new one", async () => {
    const middle = await add("middle", {
      ...both,
      installs: 100,
      has_embedding: 1,
      embedding_mode: "full",
    });
    await add("almost", { ...both, installs: 99 });
    const popular = await add("popular", { ...both, installs: 500 });
    expect(await dropBelowFloor(env)).toBe(1);
    expect(await skill(middle)).toMatchObject({
      ...both,
      has_embedding: 1,
      embedding_mode: "full",
    });
    for (const flag of ["needs_embedding", "needs_tagging"] as const) {
      expect((await listWaiting(env, flag)).sort()).toEqual([middle, popular]);
    }
  });

  test("a small skill leaves both queues, with its old vector but not its tags", async () => {
    const changed = await add("changed", {
      ...both,
      installs: 10,
      has_embedding: 1,
      embedding_mode: "full",
      tags: '["frontend"]',
    });
    // Its vector still describes its file.
    const same = await add("same", {
      installs: 10,
      needs_tagging: 1,
      has_embedding: 1,
      embedding_mode: "full",
    });
    const popular = await add("popular", both);
    await env.VECTORS.upsert(
      [changed, same].map((id) => ({ id: String(id), values: [1] })),
    );
    expect(await dropBelowFloor(env)).toBe(2);
    expect(await dropBelowFloor(env)).toBe(0);
    expect(await skill(changed)).toMatchObject({
      needs_embedding: 0,
      needs_tagging: 0,
      has_embedding: 0,
      embedding_mode: null,
      tags: '["frontend"]',
    });
    expect(await skill(same)).toMatchObject({
      needs_tagging: 0,
      has_embedding: 1,
      embedding_mode: "full",
    });
    expect(await skill(popular)).toMatchObject(both);
    expect(await env.VECTORS.describe()).toMatchObject({ vectorCount: 1 });
  });
});

describe("vectors", () => {
  const waiting = { needs_embedding: 1 };
  type Sent = { input: string[] };
  /** Voyage. `refuse` says which texts are too long for it. */
  const voyage = (
    refuse: (text: string) => boolean = () => false,
    meanwhile: () => Promise<unknown> = async () => {},
  ) => {
    const sent: string[][] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { input } = JSON.parse(init.body as string) as Sent;
        sent.push(input);
        await meanwhile();
        const bad = input.findIndex(refuse);
        if (bad !== -1) {
          return new Response(`input[${bad}] is too long`, { status: 400 });
        }
        return Response.json({
          data: input.map((_, index) => ({ index, embedding: [index] })),
        });
      }),
    );
    return sent;
  };

  test("are made from the name, description and body", async () => {
    const a = await add("a", { ...waiting, embedding_skip_reason: "old" });
    const b = await add("b", { ...waiting, description: null }, null);
    const sent = voyage();
    expect(await embedSkills(env, [a, b])).toEqual({ embedded: 2, refused: 0 });
    expect(sent).toEqual([["a\n\nAbout a\n\nBody of a", "b"]]);
    expect(await skill(a)).toMatchObject({
      needs_embedding: 0,
      has_embedding: 1,
      embedding_mode: "full",
      embedding_skip_reason: null,
    });
    expect(await env.VECTORS.describe()).toMatchObject({ vectorCount: 2 });
    // Done, so a repeat of the step pays for nothing.
    expect(await embedSkills(env, [a, b])).toEqual({ embedded: 0, refused: 0 });
    expect(sent).toHaveLength(1);
  });

  test("a small skill's is kept away from repo matching, until it grows", async () => {
    const small = await add("small", { ...waiting, installs: 499 });
    const official = await add("official", {
      ...waiting,
      installs: 1,
      curated_owner: "acme",
    });
    const inD1 = () =>
      all<{ skill: number }>("SELECT skill FROM small_skill_vectors");
    const inIndex = async () =>
      (await env.VECTORS.getByIds([small, official].map(String))).map((v) =>
        Number(v.id),
      );
    voyage();
    await embedSkills(env, [small, official]);
    expect(await inD1()).toEqual([{ skill: small }]);
    expect(await inIndex()).toEqual([official]);
    expect(await skill(small)).toMatchObject({ has_embedding: 1 });

    await run("UPDATE skills SET installs = 500, needs_embedding = 1");
    await embedSkills(env, [small]);
    expect(await inD1()).toEqual([]);
    expect(await inIndex()).toHaveLength(2);

    // And back, when its file changes after it shrank.
    await run("UPDATE skills SET installs = 499, needs_embedding = 1");
    await embedSkills(env, [small]);
    expect(await inD1()).toEqual([{ skill: small }]);
    expect(await inIndex()).toEqual([official]);

    await run("UPDATE skills SET installs = 99, needs_embedding = 1");
    await dropBelowFloor(env);
    expect(await inD1()).toEqual([]);
  });

  test("a file cut in the middle of an emoji isn't sent with half of it", async () => {
    // After "a\n\nAbout a\n\n", so the cut goes through a pair.
    const start = "a\n\nAbout a\n\n".length;
    const body = "x".repeat(MAX_INPUT_CHARS - start - 1) + "\u{1F600} more";
    const id = await add("a", waiting, body);
    const sent = voyage();
    await embedSkills(env, [id]);
    expect(sent[0]![0]).toHaveLength(MAX_INPUT_CHARS - 1);
    expect(sent[0]![0]!.endsWith("x")).toBe(true);
  });

  test("a text that is too long goes without its body, or not at all", async () => {
    const fine = await add("fine", waiting);
    const dense = await add("dense", waiting, "DENSE");
    const hopeless = await add("hopeless", {
      ...waiting,
      description: "DENSE",
      has_embedding: 1,
    });
    await env.VECTORS.upsert([{ id: String(hopeless), values: [9] }]);
    const sent = voyage((text) => text.includes("DENSE"));
    expect(await embedSkills(env, [fine, dense, hopeless])).toEqual({
      embedded: 2,
      refused: 1,
    });
    // One more request for each refusal, not one for each skill.
    expect(sent.map((texts) => texts.length)).toEqual([3, 3, 3, 2]);
    expect(await skill(fine)).toMatchObject({ embedding_mode: "full" });
    expect(await skill(dense)).toMatchObject({ embedding_mode: "minimal" });
    expect(await skill(hopeless)).toMatchObject({
      needs_embedding: 0,
      has_embedding: 0,
      embedding_skip_reason: "input_too_long",
    });
    expect(await env.VECTORS.describe()).toMatchObject({ vectorCount: 2 });
  });

  test("a file that changes meanwhile gets another vector", async () => {
    const id = await add("a", waiting);
    voyage(undefined, () => run("UPDATE skills SET content_updated_at = 2"));
    await embedSkills(env, [id]);
    expect(await skill(id)).toMatchObject({
      needs_embedding: 1,
      has_embedding: 1,
    });
  });

  test("when Voyage is down the skills keep waiting", async () => {
    const id = await add("a", waiting);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("down", { status: 500 })),
    );
    await expect(embedSkills(env, [id])).rejects.toThrow("500");
    expect(await skill(id)).toMatchObject({ needs_embedding: 1 });
  });
});

describe("categories", () => {
  const waiting = { needs_tagging: 1 };
  const answer = (high: Record<string, number>, primary?: string) =>
    ({
      scores: Object.fromEntries(
        CATEGORY_KEYS.map((k) => [k, high[k] ?? 0.05]),
      ),
      primary,
      primaryConfidence: primary ? 0.9 : 0,
      model: "test-model",
    }) as Awaited<ReturnType<typeof categorizeSkill>>;

  test("the main one comes first, and the page is rebuilt when they change", async () => {
    const id = await add("a", { ...waiting, tag_skip_reason: "old" });
    model.mockResolvedValue(
      answer({ testing: 0.95, frontend: 0.2 }, "frontend"),
    );
    expect(await tagSkills(env, [id], model)).toEqual({
      tagged: 1,
      refused: 0,
      failed: 0,
    });
    const row = await skill(id);
    expect(row).toMatchObject({
      needs_tagging: 0,
      tags: '["frontend","testing"]',
      primary_category: "frontend",
      primary_category_confidence: 0.9,
      tags_model: "test-model",
      tags_version: CATEGORIES_VERSION,
      tagged_at: expect.any(Number),
      tag_skip_reason: null,
    });
    expect(JSON.parse(row!.tag_scores as string)).toMatchObject({
      testing: 0.95,
    });
    expect(await purges()).toEqual([skillPageTag(SITE, "a")]);

    await run("DELETE FROM pending_purges");
    await run("UPDATE skills SET needs_tagging = 1");
    await tagSkills(env, [id], model);
    expect(await purges()).toEqual([]);
  });

  test("the model gets the opening of a long file", async () => {
    const id = await add("a", waiting, "x".repeat(20_000));
    model.mockResolvedValue(answer({}));
    await tagSkills(env, [id], model);
    const [sent] = model.mock.calls[0]!;
    expect(sent.content).toHaveLength(6000);
  });

  test("a refused skill keeps its tags, and a failed one keeps waiting", async () => {
    const refused = await add("refused", { ...waiting, tags: '["mobile"]' });
    const failed = await add("failed", waiting);
    const fine = await add("fine", waiting);
    model.mockImplementation(async ({ name }) => {
      if (name === "refused") throw new TaggingInputRejectedError("no");
      if (name === "failed") throw new Error("503");
      return answer({}, "frontend");
    });
    expect(await tagSkills(env, [refused, failed, fine], model)).toEqual({
      tagged: 1,
      refused: 1,
      failed: 1,
    });
    expect(await skill(refused)).toMatchObject({
      needs_tagging: 0,
      tags: '["mobile"]',
      tag_skip_reason: "input_rejected",
    });
    expect(await skill(failed)).toMatchObject({ needs_tagging: 1 });
    expect(await skill(fine)).toMatchObject({ needs_tagging: 0 });
  });

  test("a file that changes meanwhile is judged again", async () => {
    const a = await add("a", waiting);
    const b = await add("b", waiting);
    model.mockImplementation(async ({ name }) => {
      await run("UPDATE skills SET content_updated_at = 2");
      if (name === "b") throw new TaggingInputRejectedError("no");
      return answer({});
    });
    await tagSkills(env, [a, b], model);
    expect(await skill(a)).toMatchObject({ needs_tagging: 1 });
    expect(await skill(b)).toMatchObject({ needs_tagging: 1 });
  });

  test("when the model answers for none, the step fails and says why", async () => {
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push(await add(`s${i}`, waiting));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    model.mockRejectedValue(new Error("no credit left"));
    await expect(tagSkills(env, ids, model)).rejects.toThrow("none of 5");
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining("5 skills"),
      expect.objectContaining({ message: "no credit left" }),
    );
  });

  test("when the model refuses all of them, none leaves the queue", async () => {
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push(await add(`s${i}`, waiting));
    model.mockRejectedValue(new TaggingInputRejectedError("bad question"));
    await expect(tagSkills(env, ids, model)).rejects.toThrow("none of 5");
    expect(await listWaiting(env, "needs_tagging")).toHaveLength(5);
  });
});

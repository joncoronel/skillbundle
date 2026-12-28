import { introspectWorkflowInstance } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SITE_TAGS } from "../../src/lib/cache-tags";
import type { Env } from "../src/env";
import {
  clearListings,
  clearQueuedPages,
  MAX_REQUESTS,
  PAGES_PER_REQUEST,
} from "../src/live";
import { rebuildSearch } from "../src/rebuild-search";
import {
  indexBatch,
  MAX_REFUSED,
  removeOld,
  SKILLS_PER_STEP,
  startRun,
  updateSearch,
} from "../src/search-index";
import type { Part } from "../src/steps";

const live: Env = { ...env, LIVE_EFFECTS: "on" };

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const all = async <T>(sql: string) =>
  (await env.DB.prepare(sql).all<T>()).results;

async function add(skillId: string, columns: Record<string, unknown> = {}) {
  const row = {
    source: "acme/sdk",
    skill_id: skillId,
    name: skillId,
    installs: 5,
    origin: "all-time",
    created_at: 0,
    last_seen_at: 0,
    ...columns,
  };
  const names = Object.keys(row);
  const { meta } = await env.DB.prepare(
    `INSERT INTO skills (${names.join()}) VALUES (${names.map(() => "?").join()})`,
  )
    .bind(...Object.values(row))
    .run();
  return meta.last_row_id;
}

describe("clearing pages on the site", () => {
  /** The site. Returns the bodies it was sent. */
  const site = (
    answer: () => Response | Promise<Response> = () =>
      Response.json({ revalidated: true }),
  ) => {
    const sent: { tag?: string; tags?: string[] }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        expect(url).toBe("https://site.test/api/revalidate");
        expect(init.headers).toMatchObject({
          "x-revalidate-secret": "test-secret",
        });
        sent.push(JSON.parse(init.body as string));
        return answer();
      }),
    );
    return sent;
  };
  const queue = (count: number) =>
    env.DB.prepare(
      `WITH RECURSIVE n(i) AS (
         SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1)
       INSERT INTO pending_purges SELECT 'skill:a/a/s' || i, i FROM n`,
    )
      .bind(count)
      .run();
  const queued = async () =>
    (await all<{ n: number }>("SELECT count(*) AS n FROM pending_purges"))[0]!
      .n;

  test("queued pages are sent oldest first, and then forgotten", async () => {
    await queue(PAGES_PER_REQUEST + 5);
    const sent = site();
    expect(await clearQueuedPages(live)).toBe(PAGES_PER_REQUEST + 5);
    expect(sent.map((s) => s.tags!.length)).toEqual([PAGES_PER_REQUEST, 5]);
    expect(sent[0]!.tags![0]).toBe("skill:a/a/s1");
    expect(await queued()).toBe(0);
  });

  test("a batch the site refused stays queued", async () => {
    await queue(3);
    site(() => new Response("busy", { status: 503 }));
    await expect(clearQueuedPages(live)).rejects.toThrow("refused");
    expect(await queued()).toBe(3);
  });

  test("a page that changes again while it is being sent stays queued", async () => {
    await queue(2);
    site(async () => {
      await env.DB.prepare(
        "UPDATE pending_purges SET queued_at = 99 WHERE tag = 'skill:a/a/s1'",
      ).run();
      return Response.json({});
    });
    // Sent once more in the same run would be a loop, so the run ends here.
    expect(await clearQueuedPages(live)).toBe(2);
    expect(await all("SELECT * FROM pending_purges")).toEqual([
      { tag: "skill:a/a/s1", queued_at: 99 },
    ]);
  });

  test("a big backlog is spread over several runs", async () => {
    await queue(PAGES_PER_REQUEST * MAX_REQUESTS + 1);
    const sent = site();
    await clearQueuedPages(live);
    expect(sent).toHaveLength(MAX_REQUESTS);
    expect(await queued()).toBe(1);
  });

  test("the listing pages are cleared by their shared tags", async () => {
    const sent = site();
    await clearListings(live);
    expect(sent.map((s) => s.tag)).toEqual([...SITE_TAGS]);
  });

  test("before the switch nothing is sent, and the queue doesn't grow", async () => {
    await queue(3);
    const sent = site();
    await clearListings(env);
    await using instance = await introspectWorkflowInstance(
      env.CLEAR_PAGES,
      "c",
    );
    await env.CLEAR_PAGES.create({ id: "c" });
    await instance.waitForStatus("complete");
    expect(sent).toEqual([]);
    expect(await queued()).toBe(0);
  });
});

describe("the search index", () => {
  type Doc = { id: string; syncedAt: number } & Record<string, unknown>;
  /** Typesense. `refuse` says which documents it won't take. */
  const typesense = (refuse: (doc: Doc) => boolean = () => false) => {
    const docs = new Map<string, Doc>();
    const filters: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init: RequestInit) => {
        const url = new URL(input);
        expect(url.host).toBe("search.test");
        if (url.pathname === "/collections/skills_test") {
          return Response.json({ name: "skills_test" });
        }
        expect(url.pathname).toContain("/collections/skills_test/documents");
        if (init.method === "DELETE") {
          const filter = url.searchParams.get("filter_by")!;
          filters.push(filter);
          const before = Number(filter.match(/syncedAt:<(\d+)/)![1]);
          const old = [...docs.values()].filter(
            (d) => d.syncedAt < before && !filter.includes(`\`${d.id}\``),
          );
          for (const d of old) docs.delete(d.id);
          return Response.json({ num_deleted: old.length });
        }
        const lines = (init.body as string).split("\n").map((line) => {
          const doc = JSON.parse(line) as Doc;
          if (refuse(doc)) return { success: false, error: "bad" };
          docs.set(doc.id, doc);
          return { success: true };
        });
        return new Response(lines.map((l) => JSON.stringify(l)).join("\n"));
      }),
    );
    return { docs, filters };
  };
  /** Steps run in place, and a part that fails gives null. */
  const step = {
    do: (_name: string, _options: unknown, work: () => Promise<unknown>) =>
      work(),
  } as unknown as Parameters<typeof updateSearch>[1];
  const failed: unknown[] = [];
  const part: Part = async (_name, work) => {
    try {
      return await work();
    } catch (e) {
      failed.push(e);
      return null;
    }
  };
  beforeEach(() => void failed.splice(0));
  const tick = () => vi.setSystemTime(Date.now() + 1000);

  test("a document has every field a filter needs, and no empty ones", async () => {
    await add("full", {
      description: "Does things",
      install_rank: 3,
      curated_owner: "acme",
      worst_audit_status: "fail",
      worst_audit_risk_level: "HIGH",
      copy_count: 0,
      tags: '["frontend"]',
      is_github_only: 1,
    });
    await add("bare", { source: "docs.example", tags: "[]", description: "" });
    const { docs } = typesense();
    await updateSearch(live, step, part);
    const syncedAt = expect.any(Number);
    expect(docs.get("acme/sdk::full")).toEqual({
      id: "acme/sdk::full",
      name: "full",
      description: "Does things",
      source: "acme/sdk",
      owner: "acme",
      skillId: "full",
      installs: 5,
      installRank: 3,
      curatedOwner: "acme",
      isOfficial: true,
      isGitHubOnly: true,
      isDuplicate: false,
      hasContentFetchError: false,
      worstAuditStatus: "fail",
      worstAuditRiskLevel: "HIGH",
      copyCount: 0,
      tags: ["frontend"],
      syncedAt,
    });
    expect(docs.get("docs.example::bare")).toEqual({
      id: "docs.example::bare",
      name: "bare",
      source: "docs.example",
      owner: "docs.example",
      skillId: "bare",
      installs: 5,
      isOfficial: false,
      isGitHubOnly: false,
      isDuplicate: false,
      hasContentFetchError: false,
      worstAuditStatus: "unknown",
      syncedAt,
    });
  });

  test("a skill that left the catalog leaves the index", async () => {
    await add("stays");
    const id = await add("leaves");
    const { docs } = typesense();
    expect(await updateSearch(live, step, part)).toEqual({
      indexed: 2,
      removed: 0,
    });
    await env.DB.prepare("UPDATE skills SET is_delisted = 1 WHERE id = ?")
      .bind(id)
      .run();
    tick();
    expect(await updateSearch(live, step, part)).toEqual({
      indexed: 1,
      removed: 1,
    });
    expect([...docs.keys()]).toEqual(["acme/sdk::stays"]);
  });

  test("a live skill Typesense refuses isn't taken for an old one", async () => {
    await add("poison");
    await add("gone", { is_delisted: 1 });
    let refusing = false;
    const { docs } = typesense((d) => refusing && d.skillId === "poison");
    await updateSearch(live, step, part);
    docs.set("acme/sdk::gone", { id: "acme/sdk::gone", syncedAt: 1 });
    refusing = true;
    tick();
    expect(await updateSearch(live, step, part)).toEqual({
      indexed: 0,
      removed: 1,
    });
    expect([...docs.keys()]).toEqual(["acme/sdk::poison"]);
  });

  test("a refused skill with a backtick in its id can't break the filter", async () => {
    const { filters } = typesense();
    await removeOld(live, await startRun(live), ["a/a::x`y", "a/a::z"]);
    expect(filters[0]).toMatch(/^syncedAt:<\d+ && id:!=\[`a\/a::z`\]$/);
  });

  test("when Typesense refuses too many, the rest is sent and nothing removed", async () => {
    // The refused ones come first, and the good one is in the next step.
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (
         SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1)
       INSERT INTO skills (source, skill_id, name, origin, created_at, last_seen_at)
       SELECT 'a/a', i, i, 'all-time', 0, 0 FROM n`,
    )
      .bind(SKILLS_PER_STEP)
      .run();
    await add("good");
    const { docs, filters } = typesense(
      (d) => Number(d.skillId) <= MAX_REFUSED + 1,
    );
    expect(await updateSearch(live, step, part)).toBeNull();
    expect(docs.has("acme/sdk::good")).toBe(true);
    expect(String(failed[0])).toContain(`refused ${MAX_REFUSED + 1}`);
    expect(filters).toEqual([]);
  });

  test("a catalog of several steps is sent whole", async () => {
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (
         SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1)
       INSERT INTO skills (source, skill_id, name, origin, created_at,
                           last_seen_at, is_delisted)
       SELECT 'a/a', i, i, 'all-time', 0, 0, i % 5 = 0 FROM n`,
    )
      .bind(SKILLS_PER_STEP * 2)
      .run();
    const { docs } = typesense();
    const result = await updateSearch(live, step, part);
    expect(result!.indexed).toBe(SKILLS_PER_STEP * 1.6);
    expect(docs.size).toBe(SKILLS_PER_STEP * 1.6);
  });

  test("a newer run stops an older one before it can remove anything", async () => {
    await add("a");
    const { filters } = typesense();
    const older = await startRun(live);
    await indexBatch(live, 0, older);
    tick();
    await startRun(live);
    await expect(indexBatch(live, 0, older)).rejects.toThrow("newer run");
    await expect(removeOld(live, older, [])).rejects.toThrow("newer run");
    expect(filters).toEqual([]);
  });

  test("a run that is overtaken between two requests sends no more", async () => {
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (
         SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 600)
       INSERT INTO skills (source, skill_id, name, origin, created_at, last_seen_at)
       SELECT 'a/a', i, i, 'all-time', 0, 0 FROM n`,
    ).run();
    const older = await startRun(live);
    let requests = 0;
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      requests++;
      tick();
      await startRun(live);
      const lines = (init.body as string).split("\n");
      return new Response(lines.map(() => '{"success":true}').join("\n"));
    });
    await expect(indexBatch(live, 0, older)).rejects.toThrow("newer run");
    expect(requests).toBe(1);
  });

  /** Typesense's collection calls. `exists`: whether there is one to begin with. */
  function collection(exists: boolean) {
    const calls: string[] = [];
    const made: { fields: { name: string }[] }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init: RequestInit) => {
        const call = `${init.method} ${new URL(input).pathname}`;
        calls.push(call);
        if (call.endsWith("/collections/skills_test")) {
          if (!exists) return new Response("Not found", { status: 404 });
          if (init.method === "DELETE") exists = false;
        }
        if (call === "POST /collections") {
          made.push(JSON.parse(init.body as string));
          exists = true;
        }
        return Response.json({ success: true, num_deleted: 0 });
      }),
    );
    return { calls, made };
  }

  test.each([true, false])(
    "a rebuild makes the collection again and fills it (there was one: %s)",
    async (exists) => {
      await add("one");
      const { calls, made } = collection(exists);
      await expect(rebuildSearch(env, step)).rejects.toThrow("LIVE_EFFECTS");
      expect(calls).toEqual([]);
      expect(await rebuildSearch(live, step)).toEqual({
        indexed: 1,
        removed: 0,
      });
      expect(calls).toEqual([
        "DELETE /collections/skills_test",
        "GET /collections/skills_test",
        "POST /collections",
        "POST /collections/skills_test/documents/import",
        "DELETE /collections/skills_test/documents",
      ]);
      expect(made[0]!.fields.map((f) => f.name)).toContain("installs");
    },
  );

  test("the daily run repairs a rebuild that stopped after its drop", async () => {
    await add("one");
    const { made } = collection(false);
    expect(await updateSearch(live, step, part)).toEqual({
      indexed: 1,
      removed: 0,
    });
    expect(made).toHaveLength(1);
  });

  test("before the switch the index isn't touched", async () => {
    await add("a");
    typesense();
    expect(await updateSearch(env, step, part)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

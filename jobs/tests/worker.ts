import { WorkerEntrypoint } from "cloudflare:workers";
import type { Env } from "../src/env";

type VectorRow = { id: string; values: number[] };

export { default } from "../src/index";
export * from "../src/index";

const KEY = "test/vectors";

/** Vectorize has no local version. This keeps what it is given in the test
 *  bucket, which is emptied before every test. */
export class FakeVectors extends WorkerEntrypoint<Env> {
  async #stored(): Promise<VectorRow[]> {
    return (await (await this.env.FILES.get(KEY))?.json<VectorRow[]>()) ?? [];
  }
  async describe() {
    return { vectorCount: (await this.#stored()).length };
  }
  /** Like the real one it returns the right skills in only roughly the right order:
   *  here backwards, so that a test sees whether they are scored again. */
  async query(vector: number[], { topK }: { topK: number }) {
    if (topK > 100) throw new Error("topK must be at most 100");
    const distance = ({ values }: VectorRow) =>
      Math.hypot(...values.map((x, i) => x - vector[i]!));
    const matches = (await this.#stored())
      .sort((a, b) => distance(a) - distance(b))
      .slice(0, topK)
      .map(({ id }) => ({ id, score: 1 }));
    return { matches: matches.reverse() };
  }
  async getByIds(ids: string[]) {
    if (ids.length > 20) throw new Error("too many ids in payload");
    return (await this.#stored()).filter((r) => ids.includes(r.id));
  }
  async deleteByIds(ids: string[]) {
    if (ids.length > 100) throw new Error("too many ids in payload");
    const left = (await this.#stored()).filter((r) => !ids.includes(r.id));
    await this.env.FILES.put(KEY, JSON.stringify(left));
  }
  async upsert(rows: VectorRow[]) {
    const byId = new Map(
      [...(await this.#stored()), ...rows].map((r) => [r.id, r]),
    );
    await this.env.FILES.put(KEY, JSON.stringify([...byId.values()]));
  }
}

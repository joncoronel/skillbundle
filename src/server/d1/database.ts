/**
 * The parts of D1, R2 and Vectorize the site uses. Written out because Workers' own types
 * would retype the browser code (src/cloudflare-workers.d.ts).
 */
export interface Statement {
  bind(...values: unknown[]): Statement;
  all<T>(): Promise<{ results: T[] }>;
  first<T>(): Promise<T | null>;
}

export interface Database {
  prepare(sql: string): Statement;
  /** All of them or none. */
  batch<T>(statements: Statement[]): Promise<{ results: T[] }[]>;
}

export interface FileStore {
  get(key: string): Promise<{ body: ReadableStream } | null>;
}

/** Vectorize. An id is the skill's, as text. */
export interface VectorIndex {
  query(
    vector: number[],
    options: { topK: number },
  ): Promise<{ matches: { id: string }[] }>;
  getByIds(ids: string[]): Promise<{ id: string; values: ArrayLike<number> }[]>;
}

/**
 * The parts of D1 and R2 the site uses. Written out because Workers' own types
 * would retype the browser code (src/cloudflare-workers.d.ts).
 */
export interface Statement {
  bind(...values: unknown[]): Statement;
  all<T>(): Promise<{ results: T[] }>;
  first<T>(): Promise<T | null>;
}

export interface Database {
  prepare(sql: string): Statement;
}

export interface FileStore {
  get(key: string): Promise<{ body: ReadableStream } | null>;
}

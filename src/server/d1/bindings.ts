import "@tanstack/react-start/server-only";
import { env } from "cloudflare:workers";
import type { Database, FileStore, VectorIndex } from "./database";

/** The catalog database. Only a build with VITE_BACKEND=d1 is connected to it
 *  (cloudflare.config.ts). */
export function database(): Database {
  if (!env.DB) throw new Error("This Worker has no DB binding");
  return env.DB;
}

/** The raw SKILL.md files behind the History tab. */
export function files(): FileStore {
  if (!env.FILES) throw new Error("This Worker has no FILES binding");
  return env.FILES;
}

/** One vector for each skill repo matching can suggest. */
export function vectors(): VectorIndex {
  if (!env.VECTORS) throw new Error("This Worker has no VECTORS binding");
  return env.VECTORS;
}

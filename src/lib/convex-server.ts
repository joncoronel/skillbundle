import { ConvexHttpClient } from "convex/browser";
import {
  type ArgsAndOptions,
  type FunctionReference,
  type FunctionReturnType,
} from "convex/server";

// Convex reads from server code (server functions, loaders, OG images), over
// HTTP with one shared ConvexHttpClient. The function names and shapes
// follow Convex's `convex/nextjs` helpers, which this replaced.
//
// Never authenticated: a `{ token }` option is ignored. The server never
// reads a session (pages are cached for everyone), so every server read is
// public. See docs/architecture.md §8, "Server-side Convex reads are never
// authenticated".

let client: ConvexHttpClient | undefined;
function convex() {
  const url = import.meta.env.VITE_CONVEX_URL;
  if (!url) throw new Error("Missing VITE_CONVEX_URL");
  client ??= new ConvexHttpClient(url);
  return client;
}

export function fetchQuery<Q extends FunctionReference<"query">>(
  query: Q,
  ...args: ArgsAndOptions<Q, object>
): Promise<FunctionReturnType<Q>> {
  return convex().query(query, ...(args as [Q["_args"]]));
}

export function fetchAction<A extends FunctionReference<"action">>(
  action: A,
  ...args: ArgsAndOptions<A, object>
): Promise<FunctionReturnType<A>> {
  return convex().action(action, ...(args as [A["_args"]]));
}

/**
 * Fails the type check when `Row` has a field Convex doesn't return. Most fields are
 * optional, so one renamed in convex/ would still compile, and quietly vanish from
 * the page.
 */
export type FieldsExist<
  Row extends { [K in keyof Row]: K extends keyof Doc ? unknown : never },
  Doc,
> = Row;

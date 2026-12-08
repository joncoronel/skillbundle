import { ConvexHttpClient } from "convex/browser";
import {
  getFunctionName,
  type ArgsAndOptions,
  type FunctionReference,
  type FunctionReturnType,
} from "convex/server";
import { convexToJson, jsonToConvex } from "convex/values";
import type { Preloaded } from "convex/react";

// `convex/nextjs` reads over HTTP. Same here, without Next's fetch options.
//
// Never authenticated: a `{ token }` option is ignored. The Start app never
// reads a session on the server (pages are cached for everyone), so every
// server read is what a signed-out visitor may see. Signed-in data loads in
// the browser, where Convex has the Clerk token.

let client: ConvexHttpClient | undefined;
function convex() {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) throw new Error("Missing NEXT_PUBLIC_CONVEX_URL");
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

/** As convex/nextjs: the query's result, packed for `usePreloadedQuery`. */
export async function preloadQuery<Q extends FunctionReference<"query">>(
  query: Q,
  ...args: ArgsAndOptions<Q, object>
): Promise<Preloaded<Q>> {
  const value = await fetchQuery(query, ...args);
  return {
    _name: getFunctionName(query),
    _argsJSON: convexToJson((args[0] ?? {}) as never),
    _valueJSON: convexToJson(value as never),
  } as Preloaded<Q>;
}

/** As convex/nextjs: the value inside a preloaded query, for server code. */
export function preloadedQueryResult<Q extends FunctionReference<"query">>(
  preloaded: Preloaded<Q>,
): FunctionReturnType<Q> {
  return jsonToConvex(preloaded._valueJSON) as FunctionReturnType<Q>;
}

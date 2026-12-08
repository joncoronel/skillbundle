import { ConvexHttpClient } from "convex/browser";
import type {
  ArgsAndOptions,
  FunctionReference,
  FunctionReturnType,
} from "convex/server";

// `convex/nextjs` reads over HTTP. Same here, without Next's fetch options.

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

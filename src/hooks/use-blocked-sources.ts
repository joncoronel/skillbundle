import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@convex/_generated/api";

const EMPTY: readonly string[] = [];

/**
 * Which of these skills' sources are blocked as malicious
 * (convex/lib/blockedSources.ts). For skills held in this browser, whose saved
 * copy can predate the block; anything read from Convex carries `isBlocked`.
 *
 * Asked of the server rather than importing the list, which is hundreds of
 * names and would ship in every page's JavaScript.
 */
export function useBlockedSources(skills: readonly { source: string }[]): {
  blocked: readonly string[];
  pending: boolean;
  /** The check didn't run, so an empty `blocked` means nothing. */
  failed: boolean;
} {
  const sources = useMemo(
    () => [...new Set(skills.map((s) => s.source))].sort(),
    [skills],
  );
  const enabled = sources.length > 0;
  const { data, isPending, isError } = useQuery({
    ...convexQuery(api.blockedSources.whichBlocked, { sources }),
    enabled,
  });
  return {
    blocked: data ?? EMPTY,
    pending: enabled && isPending,
    failed: isError,
  };
}

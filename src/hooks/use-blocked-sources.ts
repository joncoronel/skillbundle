import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchBlockedSources } from "@/server/live";

const EMPTY: readonly string[] = [];

/**
 * Which of these skills' sources are blocked as malicious
 * (convex/lib/blockedSources.ts). For skills held in this browser, whose saved
 * copy can predate the block.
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
  const { data, isPending, isLoadingError } = useQuery({
    queryKey: ["blocked-sources", sources],
    queryFn: () => fetchBlockedSources({ data: sources }),
    staleTime: 5 * 60_000,
    enabled,
  });
  return {
    blocked: data ?? EMPTY,
    pending: enabled && isPending,
    failed: isLoadingError,
  };
}

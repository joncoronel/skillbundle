import { useEffect } from "react";
import { track } from "@/lib/analytics";

/**
 * Reports that an error boundary rendered. A rate signal, not error monitoring:
 * see the `error_boundary_shown` note in `src/lib/analytics.ts`.
 *
 * Sends the boundary name only, never `error.message`, which on a client
 * throw is arbitrary text that can carry a URL or an id.
 *
 * Fires once per mount of the fallback. A failed retry unmounts and remounts
 * it, so each failure counts once.
 */
export function useErrorReport(boundary: string): void {
  useEffect(() => {
    track("error_boundary_shown", { boundary });
  }, [boundary]);
}

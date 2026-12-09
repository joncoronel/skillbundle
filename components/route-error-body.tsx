"use client";

import Link from "@/components/link";
import { Button } from "@/components/ui/cubby-ui/button";
import { useErrorReport } from "@/hooks/use-error-report";

/** Stable ref callback — see the note on the element below. */
function focusOnMount(node: HTMLElement | null) {
  node?.focus();
}

/**
 * The shared body for the route error pages — `src/pages/main-error.tsx`,
 * `src/pages/auth/error.tsx`, and the root route's last resort
 * (`RootRouteError` in src/lib/route-errors.tsx, which explains which one
 * shows when).
 *
 * Extracted rather than copy-pasted so they cannot drift into showing a user
 * different products for the same condition.
 *
 * A `<div>`, not a `<main>`: the main layout (src/pages/main-layout.tsx) owns
 * the landmark for its whole group, so rendering one here would nest two
 * visible `<main>`s on every error in that group. The auth group has no
 * layout landmark, so src/pages/auth/error.tsx supplies one around this
 * instead, and `RootRouteError` does the same — see the notes there.
 *
 * It keeps the focus target either way, and owns its own box for both callers —
 * neither boundary should re-wrap it, or the two render at different widths.
 *
 * The focus move matters because this swaps the page body underneath whatever
 * chrome survives, which differs by group: in `(main)` the header stays, in
 * `(auth)` there is none. Either way nothing announces the change on its own.
 */
export function RouteErrorBody({
  error,
  retry,
  description,
}: {
  error: Error & { digest?: string };
  retry: () => void;
  /** One sentence naming what failed and the way out. */
  description: string;
}) {
  // Every route error page routes through here, so one call covers them all.
  // Start errors carry no `digest` (that was Next's server error id), so this
  // reports "no-digest", which is one reason the analytics note calls this a
  // rate signal rather than monitoring.
  useErrorReport(error.digest, "route");

  return (
    <div
      // A stable callback, not an inline arrow: an inline one is a new function
      // on every render, so React detaches and re-runs it each time and the
      // boundary would re-steal focus mid-interaction. Rare here, but free to
      // get right.
      ref={focusOnMount}
      tabIndex={-1}
      className="mx-auto max-w-2xl px-4 pt-24 pb-24 outline-none"
    >
      <p className="mb-8 font-mono text-xs text-muted-foreground tabular-nums">
        500 INTERNAL_ERROR
      </p>

      <h1 className="mb-6 text-hero">Something went wrong.</h1>

      <p className="mb-10 max-w-md text-base leading-relaxed text-muted-foreground">
        {description}
      </p>

      <div className="flex flex-wrap gap-3">
        <Button onClick={() => retry()}>Try again</Button>
        <Button
          variant="outline"
          nativeButton={false}
          render={<Link href="/" />}
        >
          Back home
        </Button>
      </div>

      {/* Labelled and at full muted contrast: this is the string a user is
          asked to quote in a bug report, so it should not be the least legible
          thing on the page. */}
      {error.digest ? (
        <p className="mt-10 font-mono text-xs text-muted-foreground tabular-nums">
          Error ID: {error.digest}
        </p>
      ) : null}
    </div>
  );
}

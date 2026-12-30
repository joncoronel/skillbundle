import { useState } from "react";
import Link from "@/components/link";
import { Peep } from "@/components/peep";
import { Button } from "@/components/ui/cubby-ui/button";
import { useErrorReport } from "@/hooks/use-error-report";

/** Stable ref callback — see the note on the element below. */
function focusOnMount(node: HTMLElement | null) {
  node?.focus();
}

/**
 * The shared body for the route error pages — `src/pages/main-error.tsx`
 * and the root route's last resort
 * (`RootRouteError` in src/lib/route-errors.tsx, which explains which one
 * shows when).
 *
 * Extracted rather than copy-pasted so they cannot drift into showing a user
 * different products for the same condition.
 *
 * A `<div>`, not a `<main>`: the main layout (src/pages/main-layout.tsx) owns
 * the landmark for its whole group, so rendering one here would nest two
 * visible `<main>`s on every error in that group. `RootRouteError`
 * has no layout, so it supplies one around this instead.
 *
 * It keeps the focus target either way, and owns its own box for both callers —
 * neither boundary should re-wrap it, or the two render at different widths.
 *
 * The focus move matters because this swaps the page body underneath whatever
 * chrome survives, which differs by group: in `(main)` the header stays, in
 * `(auth)` there is none. Either way nothing announces the change on its own.
 */
export function RouteErrorBody({
  retry,
  description,
}: {
  /** Re-runs the route loaders; settles when they have. */
  retry: () => Promise<void>;
  /** One sentence naming what failed and the way out. */
  description: string;
}) {
  const [retrying, setRetrying] = useState(false);
  // Every route error page routes through here, so one call covers them all.
  useErrorReport("route");

  return (
    <div
      // A stable callback, not an inline arrow: an inline one is a new function
      // on every render, so React detaches and re-runs it each time and the
      // boundary would re-steal focus mid-interaction. Rare here, but free to
      // get right.
      ref={focusOnMount}
      tabIndex={-1}
      className="mx-auto flex max-w-[40rem] flex-col items-center px-4 pt-[14vh] text-center outline-none"
    >
      <Peep isBehindEdge look={[0, 1]} className="h-16" />
      <div className="h-1.5 w-56 rounded-full bg-foreground/85" />
      <h1 className="mt-10 text-display">That didn’t work</h1>
      <p className="mt-4 max-w-[44ch] text-base text-muted-foreground">
        {description}
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-2">
        <Button
          loading={retrying}
          onClick={() => {
            setRetrying(true);
            void retry().finally(() => setRetrying(false));
          }}
        >
          Try again
        </Button>
        <Button
          variant="secondary"
          nativeButton={false}
          render={<Link href="/" />}
        >
          Back home
        </Button>
      </div>
    </div>
  );
}

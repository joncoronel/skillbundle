import { Component, useState, type ReactNode } from "react";
import { useLocation } from "@tanstack/react-router";
import { Button } from "@/components/ui/cubby-ui/button";
import { useErrorReport } from "@/hooks/use-error-report";
import { useRetry } from "@/lib/route-errors";

/**
 * Region-level error boundary for the Convex-backed data sections.
 *
 * Why this exists alongside `src/pages/main-error.tsx`: that boundary replaces the
 * whole page. These regions are the parts of a page that can fail on their own
 * — a listing, a skill body, a bundle — while the surrounding chrome
 * (breadcrumb, title, actions) is static and perfectly fine. Wrapping just the
 * region keeps the page usable and scopes the retry to the thing that broke.
 *
 * "Try again" re-runs the route loaders (`useRetry`, the same retry the route
 * error pages use) and then clears the boundary, since the failure mode is a
 * Convex read failing. Clearing alone would re-render the same failed data.
 *
 * The boundary also clears when the pathname changes. TanStack keeps a route's
 * component mounted when only its params change, so without this, one failed
 * skill or org page would keep showing the error on the next one.
 */
export function DataErrorBoundary({
  label,
  children,
}: {
  /** Names the region in the message and the error report ("this skill"). */
  label: string;
  children: ReactNode;
}) {
  const pathname = useLocation({ select: (l) => l.pathname });
  return (
    <Boundary
      resetKey={pathname}
      fallback={(reset) => <DataErrorFallback label={label} reset={reset} />}
    >
      {children}
    </Boundary>
  );
}

class Boundary extends Component<
  {
    resetKey: string;
    fallback: (reset: () => void) => ReactNode;
    children: ReactNode;
  },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) {
      this.reset();
    }
  }
  reset = () => this.setState({ failed: false });
  render() {
    return this.state.failed
      ? this.props.fallback(this.reset)
      : this.props.children;
  }
}

function DataErrorFallback({
  label,
  reset,
}: {
  label: string;
  reset: () => void;
}) {
  const retry = useRetry();
  const [retrying, setRetrying] = useState(false);

  // `label` is the boundary identity rather than the error text: it is a
  // hard-coded string from the call site ("this skill's history"), so it is
  // safe to send and tells you WHICH region broke.
  useErrorReport(label);

  return (
    // `role="alert"` because this swaps in *after* the page has committed,
    // replacing a region the reader was already waiting on. Sighted users get
    // the dashed box; without the role, a screen-reader user gets nothing at
    // all and cannot distinguish this from a fallback that never resolved.
    <div
      role="alert"
      className="rounded-2xl border border-dashed px-4 py-10 text-center dark:border-border/50"
    >
      <p className="mb-1 text-sm font-medium">Couldn&apos;t load {label}.</p>
      <p className="mb-5 text-sm text-muted-foreground">
        This is usually temporary.
      </p>
      <Button
        variant="outline"
        size="sm"
        disabled={retrying}
        onClick={() => {
          setRetrying(true);
          void retry()
            .then(reset)
            .finally(() => setRetrying(false));
        }}
      >
        {retrying ? "Trying again…" : "Try again"}
      </Button>
    </div>
  );
}

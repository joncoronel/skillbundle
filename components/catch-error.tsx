import { Component, type ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";

// `catchError` wraps a `(props, { error, retry })` fallback in an error
// boundary: `retry` re-runs the route loaders, then re-renders. Same call
// shape as Next's `next/error` helper, which DataErrorBoundary was written
// against.

export type ErrorInfo = {
  error: unknown;
  retry: () => void;
  reset: () => void;
};

type Fallback<P> = (props: P, info: ErrorInfo) => ReactNode;

export function catchError<P extends object>(fallback: Fallback<P>) {
  // The fallback calls hooks, so it renders as its own component rather than
  // inline in the class's render.
  function FallbackView({
    props,
    error,
    reset,
  }: {
    props: P;
    error: unknown;
    reset: () => void;
  }) {
    const router = useRouter();
    return fallback(props, {
      error,
      reset,
      retry: () => {
        void router.invalidate().then(reset);
      },
    });
  }

  return function Wrapper(props: P & { children?: ReactNode }) {
    return (
      <Boundary
        render={(error, reset) => (
          <FallbackView props={props} error={error} reset={reset} />
        )}
      >
        {props.children}
      </Boundary>
    );
  };
}

class Boundary extends Component<
  {
    children?: ReactNode;
    render: (error: unknown, reset: () => void) => ReactNode;
  },
  { error: unknown; failed: boolean }
> {
  state = { error: null as unknown, failed: false };
  static getDerivedStateFromError(error: unknown) {
    return { error, failed: true };
  }
  reset = () => this.setState({ error: null, failed: false });
  render() {
    return this.state.failed
      ? this.props.render(this.state.error, this.reset)
      : this.props.children;
  }
}
